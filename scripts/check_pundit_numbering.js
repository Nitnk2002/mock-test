const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const pundit = db.prepare(`
  SELECT id, title, display_number, display_title, original_title, language
  FROM tests
  WHERE id LIKE 'PUNDIT%' AND (id LIKE '%_en_%' OR id LIKE '%_hn_%')
  ORDER BY display_number ASC
  LIMIT 20
`).all();

console.log('PUNDIT EN and HN tests:');
console.table(pundit.map(p => ({
  id: p.id.slice(0, 35),
  num: p.display_number,
  disp: p.display_title,
  lang: p.language,
  orig: p.original_title.slice(0, 30)
})));
