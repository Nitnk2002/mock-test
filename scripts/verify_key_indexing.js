const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

// Check T1 first 3 questions
const t1Qs = db.prepare(`
  SELECT question_index, correct_option_id, options_json, solution_html
  FROM questions
  WHERE test_id = 'OLIVEBOARD_1000__SSC_CGL_MOCKS_2025_SSC_SUPER_PRACTICE_156'
  LIMIT 3
`).all();

console.log('--- T1 Sample Questions ---');
for (const q of t1Qs) {
  console.log(`\nQ${q.question_index}: correct_option_id = ${q.correct_option_id}`);
  const opts = JSON.parse(q.options_json);
  opts.forEach((o, i) => console.log(`  Option ${i} (or ${i+1}): en="${o.en}"`));
  console.log('  Solution:', q.solution_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200));
}

// Check T2
const t2Qs = db.prepare(`
  SELECT question_index, correct_option_id, options_json, solution_html
  FROM questions
  WHERE test_id = 'OLIVEBOARD_111_OLIVEBOARD_CGL_2025_T-2_MOCK_-1'
  LIMIT 3
`).all();

console.log('\n--- T2 Sample Questions ---');
for (const q of t2Qs) {
  console.log(`\nQ${q.question_index}: correct_option_id = ${q.correct_option_id}`);
  const opts = JSON.parse(q.options_json);
  opts.forEach((o, i) => console.log(`  Option ${i} (or ${i+1}): en="${o.en}"`));
  console.log('  Solution:', q.solution_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200));
}

// Check T3
const t3Qs = db.prepare(`
  SELECT question_index, correct_option_id, options_json, solution_html
  FROM questions
  WHERE test_id = 'PUNDIT_S_PAID_MOCKS_100_a6tmf_hn_mocks_wallah'
  LIMIT 3
`).all();

console.log('\n--- T3 Sample Questions ---');
for (const q of t3Qs) {
  console.log(`\nQ${q.question_index}: correct_option_id = ${q.correct_option_id}`);
  const opts = JSON.parse(q.options_json);
  opts.forEach((o, i) => console.log(`  Option ${i} (or ${i+1}): hi="${(o.hi||'').replace(/<[^>]+>/g, '')}"`));
  console.log('  Solution:', q.solution_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200));
}
