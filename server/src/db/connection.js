const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const config = require('../config');

// Ensure database directory exists
const usersDbDir = path.dirname(config.USERS_DB_PATH);
if (!fs.existsSync(usersDbDir)) {
  fs.mkdirSync(usersDbDir, { recursive: true });
}

// 1. Users Database (Read/Write, WAL mode, foreign keys enforced)
// Holds all user accounts, sessions, attempts, and responses in a dedicated database
const usersDb = new Database(config.USERS_DB_PATH);
usersDb.pragma('journal_mode = WAL');
usersDb.pragma('foreign_keys = ON');
// Performance tuning (safe with WAL): wait on lock instead of failing, fewer fsyncs,
// 64 MB page cache, temp tables in memory, bounded WAL growth.
usersDb.pragma('busy_timeout = 5000');
usersDb.pragma('synchronous = NORMAL');
usersDb.pragma(`cache_size = -${config.SQLITE_USERS_CACHE_KB}`);
usersDb.pragma('temp_store = MEMORY');
usersDb.pragma('wal_autocheckpoint = 1000');
usersDb.pragma('journal_size_limit = 67108864');
console.log(`[Resource Profile: ${config.RESOURCE_PROFILE}] contentDb cache: ${Math.round(config.SQLITE_CONTENT_CACHE_KB / 1024)}MB, mmap: ${Math.round(config.SQLITE_CONTENT_MMAP_BYTES / 1048576)}MB; usersDb cache: ${Math.round(config.SQLITE_USERS_CACHE_KB / 1024)}MB`);

// Initialize schema on first run
const initMigrationPath = path.join(__dirname, 'migrations', '001_initial.sql');
if (fs.existsSync(initMigrationPath)) {
  const schemaSql = fs.readFileSync(initMigrationPath, 'utf-8');
  usersDb.exec(schemaSql);
}

// Ensure last_applied_seq exists for idempotent autosave deduplication
try {
  usersDb.exec(`ALTER TABLE attempt_responses ADD COLUMN last_applied_seq INTEGER DEFAULT 0;`);
} catch (e) {
  // Column already exists
}

// Ensure custom_title exists on test_overrides for admin test renaming
try {
  usersDb.exec(`ALTER TABLE test_overrides ADD COLUMN custom_title TEXT;`);
} catch (e) {
  // Column already exists
}

// Ensure topic exists on attempt_responses for zero cross-db read-time queries
try {
  usersDb.exec(`ALTER TABLE attempt_responses ADD COLUMN topic TEXT;`);
} catch (e) {
  // Column already exists
}

// Ensure sectional timing columns exist
try { usersDb.exec(`ALTER TABLE test_overrides ADD COLUMN timing_mode TEXT;`); } catch (e) {}
try { usersDb.exec(`ALTER TABLE test_overrides ADD COLUMN section_durations_json TEXT;`); } catch (e) {}
try { usersDb.exec(`ALTER TABLE attempts ADD COLUMN timing_mode TEXT DEFAULT 'overall';`); } catch (e) {}
try { usersDb.exec(`ALTER TABLE attempts ADD COLUMN current_section_idx INTEGER DEFAULT 0;`); } catch (e) {}
try { usersDb.exec(`ALTER TABLE attempts ADD COLUMN section_started_at TEXT;`); } catch (e) {}
try { usersDb.exec(`ALTER TABLE attempts ADD COLUMN section_deadline TEXT;`); } catch (e) {}
try { usersDb.exec(`ALTER TABLE attempts ADD COLUMN section_timings_json TEXT;`); } catch (e) {}
// Grace tracking for the most recently auto-closed (expired) section; NULL when it was closed by "Submit Section"
try { usersDb.exec(`ALTER TABLE attempts ADD COLUMN prev_section_idx INTEGER;`); } catch (e) {}
try { usersDb.exec(`ALTER TABLE attempts ADD COLUMN prev_section_closed_at TEXT;`); } catch (e) {}

// Ensure question_bookmarks table exists
usersDb.exec(`
  CREATE TABLE IF NOT EXISTS question_bookmarks (
    user_id INTEGER NOT NULL,
    test_id TEXT NOT NULL,
    question_index INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, test_id, question_index),
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  );
`);

// Ensure name_change_logs table exists
usersDb.exec(`
  CREATE TABLE IF NOT EXISTS name_change_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    changed_by INTEGER NOT NULL,
    old_name TEXT NOT NULL,
    new_name TEXT NOT NULL,
    changed_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (changed_by) REFERENCES users (id) ON DELETE CASCADE
  );
`);

// 2. Content Database (Read-Only)
let contentDb = null;

function verifyContentDbInvariants(db) {
  if (!db) return;
  const invalidNegativeMarks = db.prepare(`
    SELECT COUNT(*) as count FROM questions WHERE negative_marks < 0
  `).get();
  if (invalidNegativeMarks && invalidNegativeMarks.count > 0) {
    throw new Error(`Content DB invariant violation: found ${invalidNegativeMarks.count} questions with negative_marks < 0`);
  }
  const invalidTestNegativeMarks = db.prepare(`
    SELECT COUNT(*) as count FROM tests WHERE negative_marks_per_question < 0
  `).get();
  if (invalidTestNegativeMarks && invalidTestNegativeMarks.count > 0) {
    throw new Error(`Content DB invariant violation: found ${invalidTestNegativeMarks.count} tests with negative_marks_per_question < 0`);
  }

  // No served question may have a NULL answer key.
  // Served rule (same as the questions endpoint): media_missing = 0 AND unplayable_reason IS NULL.
  const qCols = db.prepare('PRAGMA table_info(questions)').all().map((c) => c.name);
  if (qCols.includes('correct_option_id')) {
    const servedNoKey = qCols.includes('unplayable_reason')
      ? "correct_option_id IS NULL AND COALESCE(media_missing, 0) = 0 AND unplayable_reason IS NULL"
      : "correct_option_id IS NULL AND COALESCE(media_missing, 0) = 0";
    const bad = db.prepare(`SELECT COUNT(*) AS count FROM questions WHERE ${servedNoKey}`).get();
    if (bad && bad.count > 0) {
      throw new Error(`Content DB invariant violation: found ${bad.count} served questions with NULL correct_option_id (must be unplayable_reason='no_key')`);
    }
  }
}

function getContentDb() {
  if (!contentDb) {
    if (fs.existsSync(config.CONTENT_DB_PATH)) {
      contentDb = new Database(config.CONTENT_DB_PATH, { readonly: true, fileMustExist: true });
      contentDb.pragma('query_only = ON');
      // Env-driven cache and mmap sizing (small default ~64MB vs large ~256MB/512MB)
      contentDb.pragma(`cache_size = -${config.SQLITE_CONTENT_CACHE_KB}`);
      contentDb.pragma(`mmap_size = ${config.SQLITE_CONTENT_MMAP_BYTES}`);
      contentDb.pragma('temp_store = MEMORY');
      verifyContentDbInvariants(contentDb);
    } else {
      contentDb = null;
    }
  }
  return contentDb;
}

// One-time backfill of section_name, subject, and topic for older attempts
function backfillAttemptMetadata() {
  try {
    const unpopulated = usersDb.prepare(`
      SELECT DISTINCT a.id as attempt_id, a.test_id
      FROM attempt_responses ar
      JOIN attempts a ON ar.attempt_id = a.id
      WHERE (ar.section_name IS NULL OR ar.subject IS NULL OR ar.topic IS NULL)
        AND a.status IN ('submitted', 'auto_submitted')
    `).all();

    if (unpopulated.length === 0) return;

    const cDb = getContentDb();
    if (!cDb) return;

    const updateStmt = usersDb.prepare(`
      UPDATE attempt_responses
      SET section_name = ?, subject = ?, topic = ?
      WHERE attempt_id = ? AND question_index = ?
    `);

    const runBackfill = usersDb.transaction(() => {
      for (const att of unpopulated) {
        const qRows = cDb.prepare(`
          SELECT question_index, section_name, subject, topic
          FROM questions
          WHERE test_id = ?
        `).all(att.test_id);

        for (const q of qRows) {
          updateStmt.run(
            q.section_name || 'General',
            q.subject || 'Uncategorized',
            q.topic || 'General',
            att.attempt_id,
            q.question_index
          );
        }
      }
    });

    runBackfill();
  } catch (e) {
    // Non-fatal during early migration runs
  }
}

backfillAttemptMetadata();

function closeDatabases() {
  try { usersDb.pragma('wal_checkpoint(TRUNCATE)'); } catch (e) {}
  try { usersDb.close(); } catch (e) {}
  try { if (contentDb) contentDb.close(); } catch (e) {}
}

module.exports = {
  closeDatabases,
  usersDb,
  appDb: usersDb, // Alias for backward compatibility
  getContentDb,
  backfillAttemptMetadata,
  verifyContentDbInvariants,
};
