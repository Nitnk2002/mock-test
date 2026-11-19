const fs = require('fs');
const path = require('path');
const Database = require('../server/node_modules/better-sqlite3');

const dbPath = path.resolve(__dirname, '../server/data/content.db');
const db = new Database(dbPath);

// Enable WAL or standard pragma
db.pragma('journal_mode = DELETE');

function decodeEscapedTags(html) {
  if (!html || typeof html !== 'string') return html;
  return html.replace(/&lt;(\/?(?:br|p|span|div|b|i|u|sub|sup|strong|em|table|thead|tbody|tr|td|th|ul|ol|li|img|h[1-6]|blockquote)(?:\s+[^&>]*?)?\s*\/?)(?:&gt;|>)/gi, '<$1>');
}

function hasVisibleContent(str) {
  if (!str) return false;
  if (/<img\b[^>]*>/i.test(str)) return true;
  const text = str.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
  return text.length > 0;
}

console.log('=== STEP 1: FIXING T3 OPTIONS FROM RAW HTML ===');
const t3Tests = db.prepare('SELECT id, language, languages FROM tests WHERE template_cluster = ?').all('T3');
console.log(`Found ${t3Tests.length} T3 tests to re-parse.`);

const updateOptionStmt = db.prepare('UPDATE questions SET options_json = ? WHERE test_id = ? AND question_index = ?');

const updateT3OptionsTransaction = db.transaction(() => {
  let updatedQuestions = 0;
  let missingFiles = 0;

  for (const t of t3Tests) {
    const rawFilename = t.id.replace(/^PUNDIT_S_PAID_MOCKS_/, '') + '.html';
    const filePath = path.resolve(__dirname, '../PUNDIT\'S PAID MOCKS', rawFilename);

    if (!fs.existsSync(filePath)) {
      missingFiles++;
      continue;
    }

    const content = fs.readFileSync(filePath, 'utf8');
    const isHindi = t.language === 'Hindi' || (t.languages && t.languages.includes('hi'));

    const cardSplits = content.split(/<div[^>]*class=["']q-card["']/i);
    for (let i = 1; i < cardSplits.length; i++) {
      const chunk = cardSplits[i];
      const qnumMatch = chunk.match(/data-qnum=["'](\d+)["']/i);
      const qnum = qnumMatch ? parseInt(qnumMatch[1], 10) : i;

      const optPattern = /<div[^>]*class=["']option["'][^>]*data-option=["'](\d+)["'][^>]*>([\s\S]*?)(?=<div[^>]*class=["']option["']|<div[^>]*class=["']solution|<div[^>]*class=["']q-footer|\s*<\/div>\s*<\/div>\s*<\/div>|$)/gi;
      let optM;
      const opts = [];
      while ((optM = optPattern.exec(chunk)) !== null) {
        const optInner = optM[2];
        const textM = optInner.match(/<div[^>]*class=["']option-text["'][^>]*>([\s\S]*?)<\/div>\s*<div[^>]*class=["']option-selector/i)
          || optInner.match(/<div[^>]*class=["']option-text["'][^>]*>([\s\S]*?)<\/div>/i);
        let optHtml = textM ? textM[1].trim() : optInner.trim();
        optHtml = decodeEscapedTags(optHtml);
        opts.push(optHtml);
      }

      if (opts.length > 0) {
        const optionsJson = JSON.stringify(opts.map(o => isHindi ? { en: null, hi: o } : { en: o, hi: null }));
        updateOptionStmt.run(optionsJson, t.id, qnum);
        updatedQuestions++;
      }
    }
  }

  console.log(`Updated options for ${updatedQuestions} questions across ${t3Tests.length} tests (missing files: ${missingFiles}).`);
});

updateT3OptionsTransaction();

console.log('\n=== STEP 2: DECODING ESCAPED TAGS ACROSS ALL 95,794 QUESTIONS ===');
const allQuestions = db.prepare('SELECT test_id, question_index, question_en, question_hi, solution_html, options_json FROM questions').all();
console.log(`Loaded ${allQuestions.length} questions for tag decoding.`);

const updateTextStmt = db.prepare(`
  UPDATE questions 
  SET question_en = ?, question_hi = ?, solution_html = ?, options_json = ?
  WHERE test_id = ? AND question_index = ?
`);

const decodeAllTransaction = db.transaction(() => {
  let decodedStems = 0;
  for (const q of allQuestions) {
    let changed = false;
    let newEn = q.question_en;
    let newHi = q.question_hi;
    let newSol = q.solution_html;
    let newOpts = q.options_json;

    if (newEn && newEn.includes('&lt;')) {
      const fixed = decodeEscapedTags(newEn);
      if (fixed !== newEn) { newEn = fixed; changed = true; }
    }
    if (newHi && newHi.includes('&lt;')) {
      const fixed = decodeEscapedTags(newHi);
      if (fixed !== newHi) { newHi = fixed; changed = true; }
    }
    if (newSol && newSol.includes('&lt;')) {
      const fixed = decodeEscapedTags(newSol);
      if (fixed !== newSol) { newSol = fixed; changed = true; }
    }
    if (newOpts && newOpts.includes('&lt;')) {
      const fixed = decodeEscapedTags(newOpts);
      if (fixed !== newOpts) { newOpts = fixed; changed = true; }
    }

    if (changed) {
      decodedStems++;
      updateTextStmt.run(newEn, newHi, newSol, newOpts, q.test_id, q.question_index);
    }
  }
  console.log(`Decoded tags in ${decodedStems} questions.`);
});

decodeAllTransaction();

console.log('\n=== STEP 3: AUDITING QUESTIONS & MARKING UNPLAYABLE / MEDIA_MISSING ===');
const questionsAfter = db.prepare(`
  SELECT q.test_id, q.question_index, q.question_en, q.question_hi, q.options_json,
         q.media_missing, q.no_key, t.template_cluster
  FROM questions q
  JOIN tests t ON q.test_id = t.id AND q.test_version = t.version
`).all();

const markMissingStmt = db.prepare('UPDATE questions SET media_missing = 1 WHERE test_id = ? AND question_index = ?');

let newlyMarked = 0;
const markMissingTransaction = db.transaction(() => {
  for (const r of questionsAfter) {
    let opts = [];
    try { opts = JSON.parse(r.options_json || '[]'); } catch { opts = []; }

    let unplayable = false;
    if (opts.length < 2) {
      unplayable = true;
    } else {
      let emptyOpt = false;
      for (const opt of opts) {
        const enText = opt.en || opt.text_en || opt.text || '';
        const hiText = opt.hi || opt.text_hi || '';
        if (!hasVisibleContent(enText) && !hasVisibleContent(hiText)) {
          emptyOpt = true;
          break;
        }
      }
      if (emptyOpt) unplayable = true;
    }

    if (unplayable && r.media_missing !== 1) {
      markMissingStmt.run(r.test_id, r.question_index);
      newlyMarked++;
    }
  }
});
markMissingTransaction();
console.log(`Newly marked media_missing/unplayable: ${newlyMarked}`);

console.log('\n=== STEP 4: RECOMPUTING PLAYABLE COUNTS & IS_HIDDEN ON TESTS ===');
const allTests = db.prepare('SELECT id, version, total_questions, original_duration_seconds, duration_seconds FROM tests').all();

const updateTestStmt = db.prepare(`
  UPDATE tests 
  SET playable_questions = ?, playable_marks = ?, duration_seconds = ?, is_hidden = ?
  WHERE id = ? AND version = ?
`);

const recomputeTransaction = db.transaction(() => {
  let newlyHidden = 0;
  for (const t of allTests) {
    const qStats = db.prepare(`
      SELECT COUNT(*) as total,
             SUM(CASE WHEN media_missing = 0 AND no_key = 0 THEN 1 ELSE 0 END) as playable,
             SUM(CASE WHEN media_missing = 0 AND no_key = 0 THEN marks ELSE 0 END) as marks
      FROM questions
      WHERE test_id = ? AND test_version = ?
    `).get(t.id, t.version);

    const playableQ = qStats.playable || 0;
    const playableM = qStats.marks || 0;
    const totalQ = qStats.total || t.total_questions || 1;

    // Scaled duration: proportional to playable questions
    let scaledDuration = t.original_duration_seconds || t.duration_seconds || 3600;
    if (totalQ > 0) {
      scaledDuration = Math.round((playableQ / totalQ) * (t.original_duration_seconds || t.duration_seconds || 3600));
    }

    // is_hidden = 1 if > 50% missing or playable == 0
    const isHidden = (playableQ === 0 || (playableQ / totalQ) < 0.5) ? 1 : 0;
    if (isHidden === 1) newlyHidden++;

    updateTestStmt.run(playableQ, playableM, scaledDuration, isHidden, t.id, t.version);
  }
  console.log(`Recomputed playable stats for ${allTests.length} tests (total hidden tests: ${newlyHidden}).`);
});

recomputeTransaction();

db.close();
console.log('\nData fix and recomputation completed successfully!');
