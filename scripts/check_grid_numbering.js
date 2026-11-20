const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const fullMocks = db.prepare(`
  SELECT id, title, display_number, display_title, original_title, language, languages
  FROM tests
  WHERE category = 'SSC CGL' AND test_type = 'full' AND is_hidden = 0
  ORDER BY display_number ASC, id ASC
  LIMIT 10
`).all();

console.log('Top 10 Full Mocks in SSC CGL:');
console.table(fullMocks);
