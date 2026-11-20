const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const q4 = db.prepare(`
  SELECT test_id, question_index, correct_option_id, answer_source, options_json, solution_html
  FROM questions
  WHERE correct_option_id = 4
  LIMIT 5
`).all();

console.log('Sample questions with correct_option_id = 4:');
for (const q of q4) {
  console.log(`\nTest: ${q.test_id}, Q: ${q.question_index}, AnsSrc: ${q.answer_source}`);
  console.log('Options:', q.options_json);
  console.log('Solution:', q.solution_html.slice(0, 200));
}
