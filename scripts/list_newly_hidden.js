const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

// Check hidden tests
const hidden = db.prepare(`
  SELECT id, title, total_questions, playable_questions, is_hidden
  FROM tests
  WHERE is_hidden = 1
  ORDER BY id ASC
`).all();

console.log(`Total hidden tests: ${hidden.length}`);

// For each hidden test, count media_missing questions
const stmtMissing = db.prepare(`SELECT count(*) as count FROM questions WHERE test_id = ? AND media_missing = 1`);

const list = [];
for (const t of hidden) {
  const missing = stmtMissing.get(t.id).count;
  const pctMissing = ((missing / t.total_questions) * 100).toFixed(1);
  list.push({
    id: t.id,
    title: t.title,
    total: t.total_questions,
    playable: t.playable_questions,
    missing: missing,
    pctMissing: `${pctMissing}%`,
    why: `Missing questions/media: ${missing}/${t.total_questions} (${pctMissing}% > 50% threshold)`
  });
}

console.table(list);
