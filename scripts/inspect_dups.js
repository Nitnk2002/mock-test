const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const qs = db.prepare(`SELECT test_id, question_index, options_json FROM questions`).all();
let printed = 0;
for (const q of qs) {
  const opts = JSON.parse(q.options_json);
  const seen = new Set();
  let hasDup = false;
  for (const o of opts) {
    const txt = (o.en || o.hi || '').replace(/<[^>]+>/g, '').trim().toLowerCase();
    if (txt && seen.has(txt)) {
      hasDup = true;
      break;
    }
    if (txt) seen.add(txt);
  }
  if (hasDup && printed < 5) {
    printed++;
    console.log(`\nTest: ${q.test_id}, Q: ${q.question_index}`);
    console.log('Options:', opts);
  }
}
