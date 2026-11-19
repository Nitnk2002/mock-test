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

const testDbPath = path.join(testDir, 'test_content.db');

test('Read-only SQLite: Verify opening chmod 440 database without write permissions', () => {
  // 1. Create a database in WAL mode
  const dbInit = new Database(testDbPath);
  dbInit.pragma('journal_mode = WAL');
  dbInit.exec('CREATE TABLE test_data (id INTEGER PRIMARY KEY, title TEXT);');
  dbInit.exec("INSERT INTO test_data (title) VALUES ('Mock Test 1'), ('Mock Test 2');");
  // Checkpoint WAL back into main file so wal is clean
  dbInit.pragma('wal_checkpoint(TRUNCATE)');
  dbInit.close();

  // Remove any -wal and -shm files
  try { fs.unlinkSync(`${testDbPath}-wal`); } catch {}
  try { fs.unlinkSync(`${testDbPath}-shm`); } catch {}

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
