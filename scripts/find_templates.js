const fs = require('fs');
const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));

const contentDbPath = path.join(__dirname, '../server/data/content.db');
const db = new Database(contentDbPath, { readonly: true });

// Check how tests are named or clustered
const tests = db.prepare(`SELECT id, title, category, test_type FROM tests LIMIT 30`).all();
console.log('Sample tests:');
tests.slice(0, 5).forEach(t => console.log(t));

const prefixes = db.prepare(`
  SELECT substr(id, 1, instr(id || '_', '_') - 1) as prefix, count(*) as count 
  FROM tests 
  GROUP BY prefix
`).all();
console.log('Test prefixes:', prefixes);

// Let's check build.py to see how T1..T5 were determined
const buildCode = fs.readFileSync(path.join(__dirname, '../ingestion/build.py'), 'utf-8');
const clMatch = buildCode.match(/def classify_cluster[\s\S]*?return cluster/);
if (clMatch) {
  console.log('classify_cluster:\n', clMatch[0]);
} else {
  // Let's search where T1, T2, T3, T4, T5 are defined or called
  const lines = buildCode.split('\n');
  lines.forEach((l, idx) => {
    if (l.includes('def parse_t1') || l.includes('def parse_t2') || l.includes('def parse_t3') || l.includes('def parse_t4') || l.includes('def parse_t5')) {
      console.log(`Line ${idx+1}: ${l}`);
      console.log(lines.slice(idx, idx + 15).join('\n'));
    }
  });
}
