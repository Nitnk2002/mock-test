const fs = require('fs');
const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));

const contentDbPath = path.join(__dirname, '../server/data/content.db');
const db = new Database(contentDbPath, { readonly: true });

const auditReport = JSON.parse(fs.readFileSync(path.join(__dirname, '../audit_report.json'), 'utf-8'));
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

console.log('Auditing all 95,794 questions across T1..T5...');

const qCols = db.prepare(`PRAGMA table_info(questions)`).all().map(c => c.name);
console.log('Questions columns:', qCols);

const questions = db.prepare(`
  SELECT rowid, test_id, question_index, correct_option_id, options_json
  FROM questions
`).all();

console.log(`Total questions loaded from DB: ${questions.length}`);

const stats = {
  T1: { total: 0, missing: 0, out_of_range: 0, empty_correct_option: 0, duplicate_options: 0 },
  T2: { total: 0, missing: 0, out_of_range: 0, empty_correct_option: 0, duplicate_options: 0 },
  T3: { total: 0, missing: 0, out_of_range: 0, empty_correct_option: 0, duplicate_options: 0 },
  T4: { total: 0, missing: 0, out_of_range: 0, empty_correct_option: 0, duplicate_options: 0 },
  T5: { total: 0, missing: 0, out_of_range: 0, empty_correct_option: 0, duplicate_options: 0 },
  Unknown: { total: 0, missing: 0, out_of_range: 0, empty_correct_option: 0, duplicate_options: 0 },
};

function hasVisibleContent(html) {
  if (!html) return false;
  if (/<img\b[^>]*>/i.test(html)) return true;
  const text = html.replace(/<[^>]+>/g, '').trim();
  return text.length > 0;
}

function normalizeOpt(html) {
  if (!html) return '';
  return html.replace(/<[^>]+>/g, '').trim().toLowerCase();
}

const defectiveQuestions = [];
const t3Questions = [];

for (const q of questions) {
  const cl = testClusterMap[q.test_id] || 'Unknown';
  if (!stats[cl]) {
    stats[cl] = { total: 0, missing: 0, out_of_range: 0, empty_correct_option: 0, duplicate_options: 0 };
  }
  stats[cl].total++;

  if (cl === 'T3') {
    t3Questions.push(q);
  }

  let options = [];
  try {
    options = JSON.parse(q.options_json);
  } catch (e) {
    stats[cl].missing++;
    defectiveQuestions.push({ q, reason: 'unparseable_options_json' });
    continue;
  }

  if (!Array.isArray(options) || options.length === 0) {
    stats[cl].missing++;
    defectiveQuestions.push({ q, reason: 'empty_options_array' });
    continue;
  }

  // Check correct_option_id
  const cId = q.correct_option_id;
  if (cId === null || cId === undefined) {
    stats[cl].missing++;
    continue;
  }

  const cNum = Number(cId);
  if (cNum < 0 || cNum >= options.length) {
    stats[cl].out_of_range++;
    defectiveQuestions.push({ q, reason: `out_of_range_correct_id_${cNum}_options_${options.length}` });
    continue;
  }

  const matchedOpt = options[cNum];

  // Check if matched option has visible content
  const optContent = matchedOpt.en || matchedOpt.hi || matchedOpt.text || matchedOpt.text_en || matchedOpt.text_hi || matchedOpt.content || '';
  if (!hasVisibleContent(optContent)) {
    stats[cl].empty_correct_option++;
    defectiveQuestions.push({ q, reason: 'empty_correct_option_content' });
  }

  // Check duplicate options
  const seenTexts = new Set();
  let hasDup = false;
  for (const opt of options) {
    const txt = normalizeOpt(opt.en || opt.hi || opt.text || opt.text_en || opt.text_hi || opt.content || '');
    if (txt && seenTexts.has(txt)) {
      hasDup = true;
      break;
    }
    if (txt) seenTexts.add(txt);
  }
  if (hasDup) {
    stats[cl].duplicate_options++;
  }
}

console.log('\n--- Answer Key & Option Audit Results per Template ---');
console.table(stats);

console.log(`\nTotal Defective Questions Found: ${defectiveQuestions.length}`);
if (defectiveQuestions.length > 0) {
  console.log('Sample defectives:', defectiveQuestions.slice(0, 10));
}

// 50 random T3 questions comparison
console.log(`\nSelecting 50 random T3 questions for Raw HTML comparison (from ${t3Questions.length} T3 questions)...`);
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
const sample50 = shuffledT3.slice(0, 50);

const comparisons = [];
let matchCount = 0;
let mismatchCount = 0;

for (let i = 0; i < sample50.length; i++) {
  const q = sample50[i];
  const filePath = testIdToFile[q.test_id];
  if (!filePath) {
    comparisons.push({ idx: i + 1, testId: q.test_id, qIdx: q.question_index, status: 'NO_RAW_FILE' });
    continue;
  }
  const fullPath = path.join(__dirname, '..', filePath);
  if (!fs.existsSync(fullPath)) {
    comparisons.push({ idx: i + 1, testId: q.test_id, qIdx: q.question_index, status: 'FILE_NOT_FOUND', file: filePath });
    continue;
  }
  const rawHtml = fs.readFileSync(fullPath, 'utf-8');

  // Find correct map in raw HTML
  const mCorrect = rawHtml.match(/correct\s*:\s*(\{.*?\})/s);
  let rawCorrectOpt = null;
  let qHex = null;

  // Find the question card for this question index
  // The cards have id="q<hex>"
  // We can find all q-cards in order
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
  if (isMatch) matchCount++;
  else mismatchCount++;

  const optText = (dbOptions[dbCorrectId - 1]?.text || dbOptions[dbCorrectId - 1]?.text_en || dbOptions[dbCorrectId - 1]?.text_hi || '').replace(/<[^>]+>/g, '').trim().slice(0, 30);

  comparisons.push({
    idx: i + 1,
    testId: q.test_id.slice(0, 35),
    qIdx: q.question_index,
    qHex: qHex,
    rawKey: rawCorrectOpt,
    dbKey: dbCorrectId,
    optText: optText,
    match: isMatch ? 'YES' : 'MISMATCH'
  });
}

console.log('\n--- 50 Random T3 Questions Raw HTML Comparison ---');
console.table(comparisons);
console.log(`Summary: ${matchCount} MATCHED, ${mismatchCount} MISMATCHED out of 50 samples.`);
