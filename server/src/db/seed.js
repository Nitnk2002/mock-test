const { usersDb } = require('./connection');
const { hashPassword } = require('../utils/password');
const config = require('../config');

async function seedAdmin() {
  const username = process.env.ADMIN_USERNAME || config.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || config.ADMIN_PASSWORD || 'Admin@123';
  const existing = usersDb.prepare('SELECT id, role FROM users WHERE username = ?').get(username);

  if (existing) {
    console.log(`Admin user '${username}' already exists (ID: ${existing.id}, role: ${existing.role}).`);
    return existing;
  }

  const hash = await hashPassword(password);
  const now = new Date().toISOString();

  const stmt = usersDb.prepare(`
    INSERT INTO users (
      username, password_hash, display_name, role,
      must_change_password, is_active, failed_login_count,
      created_at, updated_at
    ) VALUES (?, ?, ?, 'admin', 0, 1, 0, ?, ?)
  `);

  const info = stmt.run(username, hash, 'System Administrator', now, now);
  console.log(`Admin user '${username}' seeded successfully with ID ${info.lastInsertRowid}.`);
  return { id: info.lastInsertRowid, username, role: 'admin' };
}

async function seedSampleMembers() {
  // Pre-seed sample member accounts for the study group if not present
  const members = [
    { username: 'student1', displayName: 'Student 1' },
    { username: 'student2', displayName: 'Student 2' },
    { username: 'student3', displayName: 'Student 3' },
    { username: 'student4', displayName: 'Student 4' },
    { username: 'student5', displayName: 'Student 5' },
    { username: 'student6', displayName: 'Student 6' },
  ];

  const now = new Date().toISOString();
  for (const m of members) {
    const existing = usersDb.prepare('SELECT id FROM users WHERE username = ?').get(m.username);
    if (!existing) {
      const defaultPass = `${m.username}@123`;
      const hash = await hashPassword(defaultPass);
      usersDb.prepare(`
        INSERT INTO users (
          username, password_hash, display_name, role,
          must_change_password, is_active, failed_login_count,
          created_at, updated_at
        ) VALUES (?, ?, ?, 'member', 1, 1, 0, ?, ?)
      `).run(m.username, hash, m.displayName, now, now);
      console.log(`Member '${m.username}' seeded (temp pass: ${defaultPass}).`);
    }
  }
}

if (require.main === module) {
  (async () => {
    try {
      await seedAdmin();
      if (process.argv.includes('--with-members')) {
        await seedSampleMembers();
      }
      process.exit(0);
    } catch (err) {
      console.error('Failed to seed:', err);
      process.exit(1);
    }
  })();
}

module.exports = { seedAdmin, seedSampleMembers };
