#!/usr/bin/env node
/**
 * Task 1.9: Export Active Versions
 * Exports current test versions from content.db as a JSON array of { test_id, version }.
 */

const fs = require('fs');
const path = require('path');
const { getContentDb } = require('../db/connection');

function exportActiveVersions() {
  const db = getContentDb();
  if (!db) {
    console.error('Error: content.db not found.');
    process.exit(1);
  }

  const rows = db.prepare(`
    SELECT id as test_id, version
    FROM tests
    WHERE is_current = 1
    ORDER BY id ASC
  `).all();

  const outDir = path.resolve(__dirname, '../../data');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const outFile = path.join(outDir, 'active_versions.json');
  fs.writeFileSync(outFile, JSON.stringify(rows, null, 2), 'utf-8');

  console.log(`Exported ${rows.length} active test versions to ${outFile}`);
  return rows;
}

if (require.main === module) {
  exportActiveVersions();
}

module.exports = { exportActiveVersions };
