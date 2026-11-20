const fs = require('fs');
const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const auditReport = JSON.parse(fs.readFileSync(path.join(__dirname, '../audit_report.json'), 'utf-8'));
const files = auditReport.files || [];
const fileToCluster = {};
for (const f of files) {
  const folder = f.folder || '';
  const filename = path.basename(f.file);
  const stem = path.basename(filename, path.extname(filename));
  const id = `${folder}_${stem}`.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
  fileToCluster[id] = f.template_cluster;
}

const tests = db.prepare(`SELECT id FROM tests`).all();
const testClusterMap = {};
for (const t of tests) {
  let cl = fileToCluster[t.id];
  if (!cl && t.id.startsWith('PUNDIT')) cl = 'T3';
  testClusterMap[t.id] = cl || 'Unknown';
}

const qs = db.prepare(`SELECT test_id, correct_option_id FROM questions`).all();
const cross = {};

for (const q of qs) {
  const cl = testClusterMap[q.test_id] || 'Unknown';
  const c = String(q.correct_option_id);
  if (!cross[cl]) cross[cl] = {};
  cross[cl][c] = (cross[cl][c] || 0) + 1;
}

console.log('Template vs correct_option_id:');
console.table(cross);
