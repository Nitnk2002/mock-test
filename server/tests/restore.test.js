const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const http = require('http');
const Database = require('better-sqlite3');

const testDir = path.join(__dirname, 'test_restore_sandbox');
if (fs.existsSync(testDir)) {
  fs.rmSync(testDir, { recursive: true, force: true });
}
fs.mkdirSync(testDir, { recursive: true });

const originalDbPath = path.join(testDir, 'original_users.db');
const backupGzPath = path.join(testDir, 'backup_users.db.gz');
const restoredDbPath = path.join(testDir, 'restored_users.db');

test('Backup & Restore Local Validation: Online backup -> Gzip -> Restore -> Verify -> Server Boot', async () => {
  // Step 1: Create and populate original database
  const origDb = new Database(originalDbPath);
  origDb.pragma('journal_mode = WAL');

  // Load schema
  const schemaPath = path.join(__dirname, '..', 'src', 'db', 'migrations', '001_initial.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  origDb.exec(schemaSql);
  try { origDb.exec('ALTER TABLE attempt_responses ADD COLUMN topic TEXT;'); } catch {}

  const now = new Date().toISOString();
  // Insert 3 users
  const insertUser = origDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES (?, 'hash123', ?, 'member', 0, 1, 0, ?, ?)
  `);
  const u1 = insertUser.run('cand_1', 'Candidate 1', now, now).lastInsertRowid;
  const u2 = insertUser.run('cand_2', 'Candidate 2', now, now).lastInsertRowid;
  const u3 = insertUser.run('cand_3', 'Candidate 3', now, now).lastInsertRowid;

  // Insert 5 attempts
  const insertAttempt = origDb.prepare(`
    INSERT INTO attempts (
      user_id, test_id, test_version, mode, time_option, started_at, submitted_at,
      question_set_json, status, current_question_idx,
      total_score, max_possible_score, correct_count, incorrect_count, unattempted_count,
      positive_marks, negative_marks_total, accuracy_pct, time_taken_seconds, last_autosave_at, created_at
    ) VALUES (
      ?, 'MOCK_RESTORE', 1, 'full', 'standard', ?, ?,
      '[]', 'submitted', 1,
      80, 100, 40, 10, 0,
      80, 0, 80.0, 1200, ?, ?
    )
  `);

  const attIds = [];
  for (let i = 0; i < 5; i++) {
    const att = insertAttempt.run(i % 2 === 0 ? u1 : u2, now, now, now, now);
    attIds.push(att.lastInsertRowid);
  }

  // Insert 50 responses
  const insertResp = origDb.prepare(`
    INSERT INTO attempt_responses (
      attempt_id, question_index, section_name, subject, topic,
      chosen_option, is_correct, status, time_spent_seconds, visit_count
    ) VALUES (
      ?, ?, 'General Intelligence', 'Reasoning', 'Analogy',
      1, 1, 'answered', 30, 1
    )
  `);

  origDb.transaction(() => {
    for (const aId of attIds) {
      for (let q = 0; q < 10; q++) {
        insertResp.run(aId, q);
      }
    }
  })();

  const origUserCount = origDb.prepare('SELECT count(*) as c FROM users').get().c;
  const origAttemptCount = origDb.prepare('SELECT count(*) as c FROM attempts').get().c;
  const origResponseCount = origDb.prepare('SELECT count(*) as c FROM attempt_responses').get().c;

  assert.strictEqual(origUserCount, 3);
  assert.strictEqual(origAttemptCount, 5);
  assert.strictEqual(origResponseCount, 50);

  // Step 2: Perform SQLite online non-blocking backup (equivalent to sqlite3 .backup)
  const tempBackupDb = path.join(testDir, 'temp_backup.db');
  await origDb.backup(tempBackupDb);
  origDb.close();

  // Verify integrity of the backup file
  const testBackupDb = new Database(tempBackupDb, { readonly: true });
  const integrity = testBackupDb.prepare('PRAGMA integrity_check').get();
  assert.strictEqual(integrity.integrity_check, 'ok');
  testBackupDb.close();

  // Gzip compress the verified backup file
  const rawBytes = fs.readFileSync(tempBackupDb);
  const compressedBytes = zlib.gzipSync(rawBytes);
  fs.writeFileSync(backupGzPath, compressedBytes);
  fs.unlinkSync(tempBackupDb);

  assert.strictEqual(fs.existsSync(backupGzPath), true);
  console.log(`  [OK] Verified compressed backup created (${compressedBytes.length} bytes)`);

  // Step 3: Decompress and restore into target directory
  const readGz = fs.readFileSync(backupGzPath);
  const decompressed = zlib.gunzipSync(readGz);
  fs.writeFileSync(restoredDbPath, decompressed);

  // Step 4: Verify restored database
  const restoredDb = new Database(restoredDbPath);
  const restIntegrity = restoredDb.prepare('PRAGMA integrity_check').get();
  assert.strictEqual(restIntegrity.integrity_check, 'ok');

  const restUserCount = restoredDb.prepare('SELECT count(*) as c FROM users').get().c;
  const restAttemptCount = restoredDb.prepare('SELECT count(*) as c FROM attempts').get().c;
  const restResponseCount = restoredDb.prepare('SELECT count(*) as c FROM attempt_responses').get().c;

  assert.strictEqual(restUserCount, origUserCount, 'Restored user count must match original');
  assert.strictEqual(restAttemptCount, origAttemptCount, 'Restored attempt count must match original');
  assert.strictEqual(restResponseCount, origResponseCount, 'Restored response count must match original');
  restoredDb.close();

  console.log(`  [OK] Restored database verified: ${restUserCount} users, ${restAttemptCount} attempts, ${restResponseCount} responses`);

  // Step 5: Start Express server pointing to the restored database and test API
  process.env.USERS_DB_PATH = restoredDbPath;
  process.env.ADMIN_USERNAME = 'restore_admin';
  process.env.ADMIN_PASSWORD = 'RestoreAdminPass@123';
  process.env.NODE_ENV = 'test';

  const app = require('../src/index');
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  // Make request to /healthz against the restored database
  const healthRes = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}/healthz`, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    }).on('error', reject);
  });

  assert.strictEqual(healthRes.status, 200);
  assert.strictEqual(healthRes.body.status, 'ok');
  assert.strictEqual(healthRes.body.usersDb, 'ok');
  console.log(`  [OK] Server successfully booted and responded to /healthz against restored database!`);

  await new Promise((resolve) => server.close(resolve));

  // Cleanup test sandbox
  try {
    fs.rmSync(testDir, { recursive: true, force: true });
  } catch {}
});
