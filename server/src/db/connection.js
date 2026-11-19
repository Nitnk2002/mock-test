const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const config = require('../config');

// Ensure database directory exists
const appDbDir = path.dirname(config.APP_DB_PATH);
if (!fs.existsSync(appDbDir)) {
  fs.mkdirSync(appDbDir, { recursive: true });
}

// 1. App Database (Read/Write, WAL mode, foreign keys enforced)
const appDb = new Database(config.APP_DB_PATH);
appDb.pragma('journal_mode = WAL');
appDb.pragma('foreign_keys = ON');

// Initialize schema on first run
const initMigrationPath = path.join(__dirname, 'migrations', '001_initial.sql');
if (fs.existsSync(initMigrationPath)) {
  const schemaSql = fs.readFileSync(initMigrationPath, 'utf-8');
  appDb.exec(schemaSql);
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
  appDb,
  getContentDb,
};
