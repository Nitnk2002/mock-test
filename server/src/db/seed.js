const { appDb } = require('./connection');
const { hashPassword } = require('../utils/password');

async function seedAdmin() {
  const username = 'admin';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  const existing = appDb.prepare('SELECT id, role FROM users WHERE username = ?').get(username);

  if (existing) {
    console.log(`Admin user '${username}' already exists (ID: ${existing.id}, role: ${existing.role}).`);
    return existing;
  }

  const hash = await hashPassword(password);
  const now = new Date().toISOString();

  const stmt = appDb.prepare(`
    INSERT INTO users (
      username, password_hash, display_name, role,
      must_change_password, is_active, failed_login_count,
      created_at, updated_at
    ) VALUES (?, ?, ?, 'admin', 0, 1, 0, ?, ?)
  `);

  const info = stmt.run(username, hash, 'Administrator', now, now);
  console.log(`Admin user seeded successfully with ID ${info.lastInsertRowid}.`);
  return { id: info.lastInsertRowid, username, role: 'admin' };
}

if (require.main === module) {
  seedAdmin()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Failed to seed admin user:', err);
      process.exit(1);
    });
}

module.exports = { seedAdmin };
