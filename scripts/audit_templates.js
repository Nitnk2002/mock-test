const fs = require('fs');
const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));

const contentDbPath = path.join(__dirname, '../server/data/content.db');
const db = new Database(contentDbPath, { readonly: true });

const auditReport = JSON.parse(fs.readFileSync(path.join(__dirname, '../audit_report.json'), 'utf-8'));
const files = auditReport.files || [];

// Create mapping from sanitized ID to template cluster
const fileToCluster = {};
for (const f of files) {
  const folder = f.folder || '';
  const filename = path.basename(f.file);
  const stem = path.basename(filename, path.extname(filename));
  const id = `${folder}_${stem}`.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
  fileToCluster[id] = f.template_cluster;
}

// Check how many tests in DB match
const dbTests = db.prepare(`SELECT id, title, total_questions, is_hidden FROM tests`).all();
let matchCount = 0;
const dbClusterCounts = {};
const sampleTestByCluster = {};

for (const t of dbTests) {
  let cl = fileToCluster[t.id];
  if (!cl) {
    // try fuzzy or prefix
    if (t.id.startsWith('PUNDIT')) cl = 'T3';
  }
  if (cl) {
    matchCount++;
    dbClusterCounts[cl] = (dbClusterCounts[cl] || 0) + 1;
    if (!sampleTestByCluster[cl]) sampleTestByCluster[cl] = [];
    if (sampleTestByCluster[cl].length < 3) sampleTestByCluster[cl].push(t);
  }
}

console.log(`Matched ${matchCount} / ${dbTests.length} tests to clusters:`, dbClusterCounts);
console.log('Sample tests per cluster in DB:');
for (const [cl, tests] of Object.entries(sampleTestByCluster)) {
  console.log(`\nCluster ${cl}:`);
  tests.forEach(t => console.log(`  id: ${t.id}, title: ${t.title}, total_questions: ${t.total_questions}, is_hidden: ${t.is_hidden}`));
}
