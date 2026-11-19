const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const testDir = path.join(__dirname, 'test_readonly_sandbox');
if (fs.existsSync(testDir)) {
  fs.rmSync(testDir, { recursive: true, force: true });
}
fs.mkdirSync(testDir, { recursive: true });

test('Read-only SQLite: content.db with journal_mode=DELETE without relying on chmod', () => {
  const deleteDbPath = path.join(testDir, 'content_delete_mode.db');

  // 1. Create a database in journal_mode=DELETE
  const dbInit = new Database(deleteDbPath);
  dbInit.pragma('journal_mode = DELETE');
  assert.strictEqual(dbInit.pragma('journal_mode', { simple: true }).toLowerCase(), 'delete');
  dbInit.exec('CREATE TABLE tests (id TEXT PRIMARY KEY, title TEXT);');
  dbInit.exec("INSERT INTO tests (id, title) VALUES ('test_1', 'SSC CGL Mock 1'), ('test_2', 'SSC CHSL Mock 1');");
  dbInit.close();

  // 2. Open strictly with { readonly: true, fileMustExist: true }
  const roDb = new Database(deleteDbPath, { readonly: true, fileMustExist: true });
  roDb.pragma('query_only = ON');

  // 3. Verify reads work smoothly
  const count = roDb.prepare('SELECT count(*) as c FROM tests').get();
  assert.strictEqual(count.c, 2);

  const row = roDb.prepare("SELECT title FROM tests WHERE id = 'test_1'").get();
  assert.strictEqual(row.title, 'SSC CGL Mock 1');

  // 4. Verify writes are strictly prevented by both SQLite read-only flag and query_only pragma
  assert.throws(() => {
    roDb.exec("INSERT INTO tests (id, title) VALUES ('illegal', 'Hacked');");
  }, /readonly|attempt to write a readonly database/i);

  assert.throws(() => {
    roDb.exec("UPDATE tests SET title = 'Changed' WHERE id = 'test_1';");
  }, /readonly|attempt to write a readonly database/i);

  roDb.close();

  // 5. Verify NO auxiliary write journals or WAL files were created
  assert.strictEqual(fs.existsSync(`${deleteDbPath}-wal`), false, 'WAL file must not exist');
  assert.strictEqual(fs.existsSync(`${deleteDbPath}-shm`), false, 'SHM file must not exist');
  assert.strictEqual(fs.existsSync(`${deleteDbPath}-journal`), false, 'Journal file must not exist');
});

test('Read-only SQLite: Verify opening chmod 440 database without write permissions', () => {
  const testDbPath = path.join(testDir, 'test_content.db');

  // 1. Create a database
  const dbInit = new Database(testDbPath);
  dbInit.pragma('journal_mode = DELETE');
  dbInit.exec('CREATE TABLE test_data (id INTEGER PRIMARY KEY, title TEXT);');
  dbInit.exec("INSERT INTO test_data (title) VALUES ('Mock Test 1'), ('Mock Test 2');");
  dbInit.close();

  // 2. Set file permissions to 0o440 (Read-only)
  try {
    fs.chmodSync(testDbPath, 0o440);
  } catch (e) {
    console.warn('chmod not supported on Windows filesystem, continuing test');
  }

  // 3. Open with better-sqlite3 { readonly: true, fileMustExist: true }
  const roDb = new Database(testDbPath, { readonly: true, fileMustExist: true });
  roDb.pragma('query_only = ON');

  const rows = roDb.prepare('SELECT count(*) as c FROM test_data').get();
  assert.strictEqual(rows.c, 2);

  // Verify write operation is strictly forbidden and rejected
  assert.throws(() => {
    roDb.exec("INSERT INTO test_data (title) VALUES ('Illegal Write');");
  }, /readonly|attempt to write a readonly database/i);

  roDb.close();

  // Restore permissions to allow cleanup
  try { fs.chmodSync(testDbPath, 0o660); } catch {}
  try { fs.rmSync(testDir, { recursive: true, force: true }); } catch {}
});
