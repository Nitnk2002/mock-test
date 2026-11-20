const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const samples = db.prepare(`
  SELECT question_en, solution_html, options_json
  FROM questions
  WHERE question_en LIKE '%style=%' OR solution_html LIKE '%style=%'
  LIMIT 5
`).all();

console.log('Sample inline styles in questions/solutions:');
for (const s of samples) {
  const styles = (s.question_en + ' ' + s.solution_html).match(/style=["'][^"']*["']/gi) || [];
  console.log(styles.slice(0, 5));
}

// Find questions with tables
const tables = db.prepare(`
  SELECT test_id, question_index, question_en, solution_html
  FROM questions
  WHERE question_en LIKE '%<table%' OR solution_html LIKE '%<table%'
  LIMIT 5
`).all();

console.log('\nSample questions with tables:');
tables.forEach(t => console.log(`Test: ${t.test_id}, Q: ${t.question_index}`));
