const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const nullQs = db.prepare(`SELECT no_key, answer_source, count(*) as count FROM questions WHERE correct_option_id IS NULL GROUP BY no_key, answer_source`).all();
console.table(nullQs);
