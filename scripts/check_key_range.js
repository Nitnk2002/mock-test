const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const qs = db.prepare(`SELECT question_index, correct_option_id, options_json FROM questions`).all();

let count0toNminus1 = 0;
let count1toN = 0;
let countOther = 0;
let countNull = 0;

for (const q of qs) {
  if (q.correct_option_id === null) {
    countNull++;
    continue;
  }
  const opts = JSON.parse(q.options_json);
  const n = opts.length;
  const c = Number(q.correct_option_id);
  
  if (c >= 0 && c < n) {
    count0toNminus1++;
  } else {
    countOther++;
  }
}

console.log(`Total questions: ${qs.length}`);
console.log(`Questions where 0 <= correct_option_id < options.length: ${count0toNminus1}`);
console.log(`Questions where correct_option_id is NULL: ${countNull}`);
console.log(`Questions out of range [0, n): ${countOther}`);
