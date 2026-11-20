const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const langTests = db.prepare(`
  SELECT id, title, display_number, display_title, language, languages, category, test_type
  FROM tests
  WHERE language IN ('English', 'Hindi', 'Bilingual')
  ORDER BY category, test_type, display_number ASC
  LIMIT 30
`).all();

console.log('Sample tests by language:');
console.table(langTests.map(t => ({
  id: t.id.slice(0, 30),
  title: t.title.slice(0, 30),
  num: t.display_number,
  disp: t.display_title,
  lang: t.language,
  cat: t.category,
  type: t.test_type
})));
