const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const qT3 = db.prepare(`
  SELECT question_index, correct_option_id, options_json
  FROM questions
  WHERE test_id LIKE 'PUNDIT%'
  LIMIT 5
`).all();

console.log('T3 sample options_json:');
for (const q of qT3) {
  console.log(`Q${q.question_index}, correct_option_id=${q.correct_option_id}:`);
  console.log(q.options_json);
}
