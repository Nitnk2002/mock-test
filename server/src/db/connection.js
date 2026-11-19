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

// 2. Content Database (Read-Only)
let contentDb = null;
function getContentDb() {
  if (!contentDb) {
    if (fs.existsSync(config.CONTENT_DB_PATH)) {
      contentDb = new Database(config.CONTENT_DB_PATH, { readonly: true, fileMustExist: true });
    } else {
      contentDb = null;
    }
  }
  return contentDb;
}

module.exports = {
  usersDb,
  appDb: usersDb, // Alias for backward compatibility
  getContentDb,
};
