const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const Database = require('../node_modules/better-sqlite3');
const { computeNumbering, getGroupKey, naturalSort } = require('../../scripts/compute_numbering');

test('Stable Numbering: Natural sort comparator behaves deterministically', () => {
  const list = [
    'OLIVEBOARD_100_CGL_Mock14',
    'OLIVEBOARD_2_CGL_Mock1',
    'OLIVEBOARD_10_CGL_Mock2',
    'OLIVEBOARD_1_CGL_Mock0',
    'OLIVEBOARD_20_CGL_Mock10',
  ];

  list.sort(naturalSort);

  assert.deepStrictEqual(list, [
    'OLIVEBOARD_1_CGL_Mock0',
    'OLIVEBOARD_2_CGL_Mock1',
    'OLIVEBOARD_10_CGL_Mock2',
    'OLIVEBOARD_20_CGL_Mock10',
    'OLIVEBOARD_100_CGL_Mock14',
  ]);
});

test('Stable Numbering: Gaps preserved, numbers never shifted or reused on re-import', () => {
  // Create an in-memory isolated test database
  const tempDbPath = path.join(__dirname, 'temp_stable_num_test.db');
  if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);

  const db = new Database(tempDbPath);
  db.exec(`
    CREATE TABLE tests (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      test_type TEXT NOT NULL,
      subject TEXT,
      topic TEXT,
      is_hidden INTEGER DEFAULT 0
    );
  `);

  // Insert 3 initial tests in group SSC CGL :: full
  db.exec(`
    INSERT INTO tests (id, title, category, test_type) VALUES
    ('test_cgl_01', 'CGL Tier 1 Mock 1', 'SSC CGL', 'full'),
    ('test_cgl_02', 'CGL Tier 1 Mock 2', 'SSC CGL', 'full'),
    ('test_cgl_03', 'CGL Tier 1 Mock 3', 'SSC CGL', 'full');
  `);
  db.close();

  // Run pass 1
  computeNumbering(tempDbPath);

  const db1 = new Database(tempDbPath);
  const rows1 = db1.prepare('SELECT id, display_number, display_title, original_title FROM tests ORDER BY display_number ASC').all();
  assert.strictEqual(rows1.length, 3);
  assert.strictEqual(rows1[0].display_number, 1);
  assert.strictEqual(rows1[0].display_title, 'Mock Test 1');
  assert.strictEqual(rows1[0].original_title, 'CGL Tier 1 Mock 1');
  assert.strictEqual(rows1[1].display_number, 2);
  assert.strictEqual(rows1[2].display_number, 3);

  // Simulate deleting or hiding test_cgl_02 (creates a gap in numbers 1, [gap 2], 3)
  db1.prepare('DELETE FROM tests WHERE id = ?').run('test_cgl_02');

  // Insert a new test: 'test_cgl_04'
  db1.prepare(`
    INSERT INTO tests (id, title, category, test_type) VALUES
    ('test_cgl_04', 'CGL Tier 1 Mock 4', 'SSC CGL', 'full')
  `).run();
  db1.close();

  // Run pass 2 (re-import simulation)
  computeNumbering(tempDbPath);

  const db2 = new Database(tempDbPath);
  const rows2 = db2.prepare('SELECT id, display_number, display_title FROM tests ORDER BY display_number ASC').all();

  // Invariant 1: test_cgl_01 and test_cgl_03 MUST retain their original numbers 1 and 3
  const t1 = rows2.find((r) => r.id === 'test_cgl_01');
  const t3 = rows2.find((r) => r.id === 'test_cgl_03');
  const t4 = rows2.find((r) => r.id === 'test_cgl_04');

  assert.strictEqual(t1.display_number, 1, 'Existing test 1 must keep display_number 1');
  assert.strictEqual(t3.display_number, 3, 'Existing test 3 must keep display_number 3 (gap 2 is NOT collapsed)');

  // Invariant 2: New test gets the next number (4), never reusing the deleted test 2's number
  assert.strictEqual(t4.display_number, 4, 'New test must receive next available number 4, never reusing gap 2');

  // Clean up
  db2.close();
  if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
  if (fs.existsSync(`${tempDbPath}.pre-numbering.bak`)) fs.unlinkSync(`${tempDbPath}.pre-numbering.bak`);
});

test('Stable Numbering: Verified on live content.db', () => {
  const liveDbPath = path.resolve(__dirname, '../data/content.db');
  const db = new Database(liveDbPath, { readonly: true });
  
  // Verify all tests have non-null display_number, display_title, original_title
  const invalid = db.prepare(`
    SELECT COUNT(*) as count
    FROM tests
    WHERE display_number IS NULL OR display_title IS NULL OR original_title IS NULL
  `).get();

  assert.strictEqual(invalid.count, 0, 'Every test must have stable numbering and titles populated');

  // Verify uniqueness of display_number per group in test_numbering registry
  const dupes = db.prepare(`
    SELECT group_key, display_number, COUNT(*) as c
    FROM test_numbering
    GROUP BY group_key, display_number
    HAVING c > 1
  `).all();

  assert.strictEqual(dupes.length, 0, 'Display numbers must be unique within each group');
  db.close();
});
