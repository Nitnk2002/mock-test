/**
 * scripts/compute_numbering.js
 * 
 * Computes deterministic, stable numbering and display titles for all tests in content.db.
 * Numbering is partitioned by (category, test_type, subject/topic).
 * Guaranteed invariants:
 *  - Order: Natural alphanumeric sort by test id
 *  - Gaps: Hidden/deleted tests retain their number; gaps are allowed and never collapsed
 *  - Stability: Numbers are permanently recorded in test_numbering table and never shifted or reused
 *  - Idempotency: Re-running multiple times produces the exact same numbering
 */

const fs = require('fs');
const path = require('path');
const Database = require('../server/node_modules/better-sqlite3');

function getGroupKey(t) {
  const cat = (t.category || 'other').trim().toLowerCase().replace(/\s+/g, '_');
  const type = (t.test_type || 'full').trim().toLowerCase();
  if (t.category === 'Subject Practice') {
    const subj = (t.subject || 'All').trim().toLowerCase().replace(/\s+/g, '_');
    const top = (t.topic || 'General').trim().toLowerCase().replace(/\s+/g, '_');
    return `${cat}::${type}::${subj}::${top}`;
  }
  if (t.category === 'RBE') {
    const exam = (t.exam || 'General').trim().toLowerCase().replace(/\s+/g, '_');
    const subj = (t.subject || 'All').trim().toLowerCase().replace(/\s+/g, '_');
    if (type === 'sectional') {
      return `${cat}::${type}::${exam}::${subj}`;
    }
    if (type === 'topic') {
      const top = (t.topic || 'General').trim().toLowerCase().replace(/\s+/g, '_');
      return `${cat}::${type}::${subj}::${top}`;
    }
    return `${cat}::${type}::${exam}`;
  }
  return `${cat}::${type}`;
}

function naturalSort(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function computeNumbering(dbPath, { dryRun = false } = {}) {
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database file not found at: ${dbPath}`);
  }

  // Back up content.db before modifying
  if (!dryRun) {
    const backupPath = `${dbPath}.pre-numbering.bak`;
    if (!fs.existsSync(backupPath)) {
      fs.copyFileSync(dbPath, backupPath);
      console.log(`[BACKUP] Created backup at ${backupPath}`);
    }
  }

  const db = new Database(dbPath);
  db.pragma('foreign_keys = OFF'); // Safe during schema migrations

  try {
    // 1. Ensure columns exist on tests table
    const tableInfo = db.prepare('PRAGMA table_info(tests)').all();
    const colNames = new Set(tableInfo.map((c) => c.name));

    if (!colNames.has('display_number')) {
      db.exec('ALTER TABLE tests ADD COLUMN display_number INTEGER;');
    }
    if (!colNames.has('display_title')) {
      db.exec('ALTER TABLE tests ADD COLUMN display_title TEXT;');
    }
    if (!colNames.has('original_title')) {
      db.exec('ALTER TABLE tests ADD COLUMN original_title TEXT;');
    }

    // 2. Ensure persistent registry table exists
    db.exec(`
      CREATE TABLE IF NOT EXISTS test_numbering (
        group_key TEXT NOT NULL,
        test_id TEXT NOT NULL,
        display_number INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (group_key, test_id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_group_disp_num ON test_numbering (group_key, display_number);
      CREATE INDEX IF NOT EXISTS idx_test_numbering_tid ON test_numbering (test_id);
    `);

    // 3. Load all existing assignments from test_numbering
    const existingRows = db.prepare('SELECT group_key, test_id, display_number FROM test_numbering').all();
    const assignedMap = new Map(); // key: `${groupKey}::${testId}` -> displayNumber
    const groupMaxMap = new Map(); // key: groupKey -> max(displayNumber)

    for (const r of existingRows) {
      assignedMap.set(`${r.group_key}::${r.test_id}`, r.display_number);
      const currentMax = groupMaxMap.get(r.group_key) || 0;
      if (r.display_number > currentMax) {
        groupMaxMap.set(r.group_key, r.display_number);
      }
    }

    // 4. Load all tests from database
    const examSelect = colNames.has('exam') ? 'exam,' : 'NULL as exam,';
    const allTests = db.prepare(`
      SELECT id, title, category, test_type, subject, topic, ${examSelect} display_number, original_title
      FROM tests
    `).all();

    // Group tests by group_key
    const groups = new Map();
    for (const t of allTests) {
      const gKey = getGroupKey(t);
      if (!groups.has(gKey)) groups.set(gKey, []);
      groups.get(gKey).push(t);
    }

    const insertRegistryStmt = db.prepare(`
      INSERT INTO test_numbering (group_key, test_id, display_number, created_at)
      VALUES (?, ?, ?, ?)
    `);

    const updateTestStmt = db.prepare(`
      UPDATE tests
      SET display_number = ?,
          display_title = ?,
          original_title = COALESCE(original_title, title)
      WHERE id = ?
    `);

    let newAssignmentsCount = 0;
    let totalUpdatedCount = 0;
    const now = new Date().toISOString();

    const runTransaction = db.transaction(() => {
      for (const [gKey, testsInGroup] of groups.entries()) {
        // Sort deterministically by id
        testsInGroup.sort((a, b) => naturalSort(a.id, b.id));

        let currentMax = groupMaxMap.get(gKey) || 0;

        for (const t of testsInGroup) {
          const mapKey = `${gKey}::${t.id}`;
          let num = assignedMap.get(mapKey);

          if (!num) {
            currentMax += 1;
            num = currentMax;
            assignedMap.set(mapKey, num);
            groupMaxMap.set(gKey, num);
            insertRegistryStmt.run(gKey, t.id, num, now);
            newAssignmentsCount++;
          }

          const displayTitle = `Mock Test ${num}`;
          updateTestStmt.run(num, displayTitle, t.id);
          totalUpdatedCount++;
        }
      }
    });

    if (!dryRun) {
      runTransaction();
      // Ensure journal_mode remains DELETE as required
      db.pragma('journal_mode = DELETE');
      console.log(`[SUCCESS] Numbered ${totalUpdatedCount} tests across ${groups.size} groups. (${newAssignmentsCount} new registry entries created).`);
    } else {
      console.log(`[DRY-RUN] Would process ${totalUpdatedCount} tests across ${groups.size} groups.`);
    }

    return {
      groupsCount: groups.size,
      totalUpdated: totalUpdatedCount,
      newAssignments: newAssignmentsCount,
    };
  } finally {
    db.close();
  }
}

if (require.main === module) {
  const dbPath = path.resolve(__dirname, '../server/data/content.db');
  console.log(`Computing stable numbering on ${dbPath}...`);
  computeNumbering(dbPath);
}

module.exports = { computeNumbering, getGroupKey, naturalSort };
