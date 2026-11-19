const { appDb } = require('./connection');

console.log('Journal mode:', appDb.pragma('journal_mode', { simple: true }));
console.log('Foreign keys:', appDb.pragma('foreign_keys', { simple: true }));

const tables = appDb.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
console.log('Tables in app.db:', tables.map(t => t.name));
