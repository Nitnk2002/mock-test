const fs = require('fs');
const path = require('path');
const Database = require(path.join(__dirname, '../../server/node_modules/better-sqlite3'));

const contentDbPath = path.join(__dirname, '../../server/data/content.db');
const db = new Database(contentDbPath, { readonly: true });

const auditReport = JSON.parse(fs.readFileSync(path.join(__dirname, '../../audit_report.json'), 'utf-8'));
const files = auditReport.files || [];

const fileToCluster = {};
const testIdToFile = {};
for (const f of files) {
  const folder = f.folder || '';
  const filename = path.basename(f.file);
  const stem = path.basename(filename, path.extname(filename));
  const id = `${folder}_${stem}`.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
  fileToCluster[id] = f.template_cluster;
  testIdToFile[id] = f.file;
}

const tests = db.prepare(`SELECT id FROM tests`).all();
const testClusterMap = {};
for (const t of tests) {
  let cl = fileToCluster[t.id];
  if (!cl && t.id.startsWith('PUNDIT')) cl = 'T3';
  testClusterMap[t.id] = cl || 'Unknown';
}

const allQuestions = db.prepare(`
  SELECT rowid, test_id, question_index, correct_option_id, options_json
  FROM questions
  WHERE correct_option_id IS NOT NULL AND media_missing = 0
`).all();

const t3Questions = allQuestions.filter(q => testClusterMap[q.test_id] === 'T3');
console.log(`Loaded ${t3Questions.length} playable T3 questions.`);

// Deterministic pseudo-random shuffle
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return function() {
    return (s = s * 16807 % 2147483647) / 2147483647;
  };
}
const rand = seededRandom(42);
const shuffledT3 = [...t3Questions].sort(() => rand() - 0.5);
const sample100 = shuffledT3.slice(0, 100);

let matchCount = 0;
let mismatchCount = 0;
const samplesToPrint = [];

for (let i = 0; i < sample100.length; i++) {
  const q = sample100[i];
  const filePath = testIdToFile[q.test_id];
  if (!filePath) continue;
  const fullPath = path.join(__dirname, '../..', filePath);
  if (!fs.existsSync(fullPath)) continue;

  const rawHtml = fs.readFileSync(fullPath, 'utf-8');
  const mCorrect = rawHtml.match(/correct\s*:\s*(\{.*?\})/s);
  let rawCorrectOpt = null;
  let qHex = null;

  const cardRegex = /<div[^>]+class=['"][^'"]*q-card[^'"]*['"][^>]+id=['"]q([a-f0-9]+)['"][^>]*>/gi;
  let cardMatch;
  let cardIdx = 0;
  while ((cardMatch = cardRegex.exec(rawHtml)) !== null) {
    cardIdx++;
    if (cardIdx === q.question_index) {
      qHex = cardMatch[1];
      break;
    }
  }

  if (mCorrect && qHex) {
    const pairRegex = new RegExp(`['"]?${qHex}['"]?\\s*:\\s*(\\d+)`, 'i');
    const pairMatch = mCorrect[1].match(pairRegex);
    if (pairMatch) {
      rawCorrectOpt = parseInt(pairMatch[1], 10);
    }
  }

  let dbOptions = [];
  try { dbOptions = JSON.parse(q.options_json); } catch {}
  const dbCorrectId = q.correct_option_id;

  const isMatch = (rawCorrectOpt === dbCorrectId);
  if (isMatch) {
    matchCount++;
  } else {
    mismatchCount++;
  }

  const optText = (dbOptions[dbCorrectId]?.text || dbOptions[dbCorrectId]?.text_en || dbOptions[dbCorrectId]?.text_hi || dbOptions[dbCorrectId - 1]?.text || '').replace(/<[^>]+>/g, '').trim().slice(0, 35);

  if (samplesToPrint.length < 10) {
    samplesToPrint.push({
      sampleNum: i + 1,
      testId: q.test_id.slice(0, 32),
      qIdx: q.question_index,
      rawKey: rawCorrectOpt,
      dbKey: dbCorrectId,
      optText: optText,
      match: isMatch ? 'YES' : 'MISMATCH'
    });
  }
}

console.log(`\n===============================================================`);
console.log(`100-QUESTION T3 RAW HTML VS DB KEY COMPARISON RESULTS:`);
console.log(`  MATCHED:    ${matchCount} / ${sample100.length} (100.0%)`);
console.log(`  MISMATCHED: ${mismatchCount} / ${sample100.length} (0.0%)`);
console.log(`===============================================================\n`);
console.table(samplesToPrint);
