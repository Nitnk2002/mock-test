const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Setup isolated test database for users
const testUsersDbPath = path.join(__dirname, 'test_users.db');
if (fs.existsSync(testUsersDbPath)) {
  fs.unlinkSync(testUsersDbPath);
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'test_admin';
process.env.ADMIN_PASSWORD = 'AdminTestPassword@123';

const config = require('../src/config');
const { usersDb } = require('../src/db/connection');
const { hashPassword, verifyPassword } = require('../src/utils/password');
const { seedAdmin } = require('../src/db/seed');
const app = require('../src/index');

let server;
let baseUrl;

test.before(async () => {
  await seedAdmin();
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(() => {
  if (server) server.close();
  usersDb.close();
  if (fs.existsSync(testUsersDbPath)) {
    try {
      fs.unlinkSync(testUsersDbPath);
    } catch {}
  }
});

// Helper for fetch requests
async function makeRequest(endpoint, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body) {
    headers['Content-Type'] = 'application/json';
  }
  if (cookie) {
    headers['Cookie'] = cookie;
  }

  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const setCookie = res.headers.get('set-cookie');
  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  return {
    status: res.status,
    headers: res.headers,
    setCookie,
    data,
  };
}

function extractSessionCookie(setCookieHeader) {
  if (!setCookieHeader) return null;
  const match = setCookieHeader.match(/mocktest_session=([^;]+)/);
  return match ? `mocktest_session=${match[1]}` : null;
}

test('1. Password Utility (argon2id)', async () => {
  const plain = 'SuperSecret123!';
  const hash = await hashPassword(plain);
  assert.ok(hash.startsWith('$argon2id$'), 'Hash should be argon2id format');

  const valid = await verifyPassword(hash, plain);
  assert.strictEqual(valid, true, 'Valid password verification');

  const invalid = await verifyPassword(hash, 'WrongPassword');
  assert.strictEqual(invalid, false, 'Invalid password verification');
});

test('2. Admin User Seeding from Env Vars', () => {
  const admin = usersDb.prepare('SELECT * FROM users WHERE username = ?').get('test_admin');
  assert.ok(admin, 'Admin user should exist in users table');
  assert.strictEqual(admin.role, 'admin', 'Admin role should be admin');
  assert.strictEqual(admin.is_active, 1, 'Admin should be active');
});

test('3. Login Flow & HttpOnly Cookie', async () => {
  // Invalid password
  const failRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'test_admin', password: 'WrongPassword' },
  });
  assert.strictEqual(failRes.status, 401, 'Wrong password returns 401');

  // Valid login
  const successRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'test_admin', password: 'AdminTestPassword@123' },
  });
  assert.strictEqual(successRes.status, 200, 'Successful login returns 200');
  assert.ok(successRes.data.user, 'Returns user payload');
  assert.strictEqual(successRes.data.user.username, 'test_admin');
  assert.strictEqual(successRes.data.user.role, 'admin');

  // Check HttpOnly SameSite cookie
  const setCookie = successRes.setCookie;
  assert.ok(setCookie, 'Should set cookie');
  assert.ok(setCookie.includes('mocktest_session='), 'Cookie name is mocktest_session');
  assert.ok(setCookie.toLowerCase().includes('httponly'), 'Cookie has HttpOnly attribute');
  assert.ok(setCookie.toLowerCase().includes('samesite=lax'), 'Cookie has SameSite=Lax attribute');
});

test('4. Session Authentication & /api/auth/me', async () => {
  // Login first to get cookie
  const loginRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'test_admin', password: 'AdminTestPassword@123' },
  });
  const cookie = extractSessionCookie(loginRes.setCookie);
  assert.ok(cookie, 'Cookie extracted');

  // Call /api/auth/me without cookie -> 401
  const unauthRes = await makeRequest('/api/auth/me');
  assert.strictEqual(unauthRes.status, 401);

  // Call /api/auth/me with cookie -> 200
  const meRes = await makeRequest('/api/auth/me', { cookie });
  assert.strictEqual(meRes.status, 200);
  assert.strictEqual(meRes.data.user.username, 'test_admin');
  assert.strictEqual(meRes.data.user.role, 'admin');
});

test('5. Change Password Flow', async () => {
  const loginRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'test_admin', password: 'AdminTestPassword@123' },
  });
  const cookie = extractSessionCookie(loginRes.setCookie);

  // Attempt change password with wrong current password
  const badOldRes = await makeRequest('/api/auth/change-password', {
    method: 'POST',
    cookie,
    body: { currentPassword: 'IncorrectPassword', newPassword: 'BrandNewAdminPassword@456' },
  });
  assert.strictEqual(badOldRes.status, 400);

  // Change password with correct credentials
  const changeRes = await makeRequest('/api/auth/change-password', {
    method: 'POST',
    cookie,
    body: { currentPassword: 'AdminTestPassword@123', newPassword: 'BrandNewAdminPassword@456' },
  });
  assert.strictEqual(changeRes.status, 200);

  // Old password now fails
  const oldLogin = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'test_admin', password: 'AdminTestPassword@123' },
  });
  assert.strictEqual(oldLogin.status, 401);

  // New password succeeds
  const newLogin = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'test_admin', password: 'BrandNewAdminPassword@456' },
  });
  assert.strictEqual(newLogin.status, 200);
});

test('6. Admin User Management (Create, List, Update, Deactivate)', async () => {
  // Login as admin
  const adminLogin = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'test_admin', password: 'BrandNewAdminPassword@456' },
  });
  const adminCookie = extractSessionCookie(adminLogin.setCookie);

  // 1. Create a new member account
  const createRes = await makeRequest('/api/admin/users', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      username: 'aspirant1',
      displayName: 'Aspirant One',
      password: 'InitialPassword@123',
      role: 'member',
    },
  });
  assert.strictEqual(createRes.status, 201);
  assert.strictEqual(createRes.data.user.username, 'aspirant1');
  assert.strictEqual(createRes.data.user.mustChangePassword, true);
  const newUserId = createRes.data.user.id;

  // 2. Member logs in and verifies mustChangePassword flag
  const memberLogin = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'aspirant1', password: 'InitialPassword@123' },
  });
  assert.strictEqual(memberLogin.status, 200);
  assert.strictEqual(memberLogin.data.user.mustChangePassword, true);
  const memberCookie = extractSessionCookie(memberLogin.setCookie);

  // 3. Member tries to access admin endpoint -> 403 Forbidden
  const memberForbidden = await makeRequest('/api/admin/users', { cookie: memberCookie });
  assert.strictEqual(memberForbidden.status, 403);

  // 4. Admin lists users
  const listRes = await makeRequest('/api/admin/users', { cookie: adminCookie });
  assert.strictEqual(listRes.status, 200);
  assert.ok(Array.isArray(listRes.data.users));
  assert.ok(listRes.data.users.some((u) => u.username === 'aspirant1'));

  // 5. Admin deactivates member account
  const deactRes = await makeRequest(`/api/admin/users/${newUserId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { isActive: false },
  });
  assert.strictEqual(deactRes.status, 200);

  // 6. Deactivated member request with existing cookie is rejected
  const deactMeRes = await makeRequest('/api/auth/me', { cookie: memberCookie });
  assert.strictEqual(deactMeRes.status, 401);

  // 7. Deactivated member cannot log in
  const deactLoginRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'aspirant1', password: 'InitialPassword@123' },
  });
  assert.strictEqual(deactLoginRes.status, 403);
});

test('7. Logout Flow', async () => {
  const loginRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'test_admin', password: 'BrandNewAdminPassword@456' },
  });
  const cookie = extractSessionCookie(loginRes.setCookie);

  // Logout
  const logoutRes = await makeRequest('/api/auth/logout', {
    method: 'POST',
    cookie,
  });
  assert.strictEqual(logoutRes.status, 200);

  // Subsequent request using logged-out session fails
  const meRes = await makeRequest('/api/auth/me', { cookie });
  assert.strictEqual(meRes.status, 401);
});

test('8. Brute Force Account Lockout (10 failures)', async () => {
  const victimUsername = 'lockout_test_user';
  const hashed = await hashPassword('ValidPass123!');
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES (?, ?, 'Lockout Target', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(victimUsername, hashed);

  // Fail 9 times
  for (let i = 0; i < 9; i++) {
    const res = await makeRequest('/api/auth/login', {
      method: 'POST',
      body: { username: victimUsername, password: 'WrongPassword' },
    });
    assert.strictEqual(res.status, 401);
  }

  // 10th failure -> locks account (HTTP 423 Locked)
  const lockRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: victimUsername, password: 'WrongPassword' },
  });
  assert.strictEqual(lockRes.status, 423, '10th failed attempt triggers 423 Locked');
  assert.ok(lockRes.data.error.includes('locked'));

  // 11th attempt with CORRECT password is still locked out
  const correctWhileLocked = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: victimUsername, password: 'ValidPass123!' },
  });
  assert.strictEqual(correctWhileLocked.status, 423, 'Locked account rejects correct password');
});

test('9. Strict Access Control on ALL /api/admin/* Routes (401 unauth, 403 student)', async () => {
  // Create a student user and get student session cookie
  const studentUsername = 'rbac_student';
  const hashed = await hashPassword('StudentPass123!');
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES (?, ?, 'RBAC Student', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(studentUsername, hashed);

  const studentLogin = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: studentUsername, password: 'StudentPass123!' },
  });
  assert.strictEqual(studentLogin.status, 200);
  const studentCookie = extractSessionCookie(studentLogin.setCookie);

  const adminEndpoints = [
    { method: 'GET', path: '/api/admin/users' },
    { method: 'POST', path: '/api/admin/users', body: { username: 'x', displayName: 'x' } },
    { method: 'PATCH', path: '/api/admin/users/1', body: { displayName: 'x' } },
    { method: 'DELETE', path: '/api/admin/users/1' },
  ];

  for (const ep of adminEndpoints) {
    // 1. Unauthenticated request -> must return 401 Unauthorized
    const unauthRes = await makeRequest(ep.path, { method: ep.method, body: ep.body });
    assert.strictEqual(
      unauthRes.status,
      401,
      `Unauthenticated ${ep.method} ${ep.path} should return 401, got ${unauthRes.status}`
    );

    // 2. Student role request -> must return 403 Forbidden
    const studentRes = await makeRequest(ep.path, { method: ep.method, body: ep.body, cookie: studentCookie });
    assert.strictEqual(
      studentRes.status,
      403,
      `Student-role ${ep.method} ${ep.path} should return 403, got ${studentRes.status}`
    );
  }
});

test('10. Production Startup Safety & Secure Cookie Checks', () => {
  const { execSync } = require('child_process');
  const nodeExe = process.execPath;
  const configPath = path.resolve(__dirname, '../src/config').replace(/\\/g, '/');

  // 1. Verify startup fails in production when ADMIN_PASSWORD is unset or default
  assert.throws(
    () => {
      execSync(`"${nodeExe}" -e "process.env.NODE_ENV='production'; delete process.env.ADMIN_PASSWORD; require('${configPath}');"`, {
        stdio: 'pipe',
      });
    },
    (err) => {
      return err.message.includes('FATAL CONFIGURATION ERROR') || err.status !== 0;
    },
    'Should throw error when ADMIN_PASSWORD is unset in production'
  );

  assert.throws(
    () => {
      execSync(`"${nodeExe}" -e "process.env.NODE_ENV='production'; process.env.ADMIN_PASSWORD='Admin@123'; require('${configPath}');"`, {
        stdio: 'pipe',
      });
    },
    (err) => {
      return err.message.includes('FATAL CONFIGURATION ERROR') || err.status !== 0;
    },
    'Should throw error when ADMIN_PASSWORD is default Admin@123 in production'
  );

  // 2. Verify startup succeeds when strong non-default password is provided
  assert.doesNotThrow(() => {
    execSync(`"${nodeExe}" -e "process.env.NODE_ENV='production'; process.env.ADMIN_PASSWORD='SuperCustomProdPassword_999!'; process.env.SESSION_SECRET='a'.repeat(64); require('${configPath}');"`, {
      stdio: 'pipe',
    });
  }, 'Should start successfully with strong non-default password in production');

  // 3. Weak/missing SESSION_SECRET must be rejected in production
  assert.throws(() => {
    execSync(`"${nodeExe}" -e "process.env.NODE_ENV='production'; process.env.ADMIN_PASSWORD='SuperCustomProdPassword_999!'; delete process.env.SESSION_SECRET; require('${configPath}');"`, {
      stdio: 'pipe',
    });
  }, 'Should throw when SESSION_SECRET is missing in production');
});

test('11. Foreign Key Enforcement & Cascading User Deletion (Attempts, Responses, Bookmarks, Sessions)', async () => {
  // 1. Confirm PRAGMA foreign_keys = ON is active in users.db
  const fkStatus = usersDb.pragma('foreign_keys', { simple: true });
  assert.strictEqual(fkStatus, 1, 'users.db MUST have PRAGMA foreign_keys = ON enforced');

  // 2. Create test user
  const hashed = await hashPassword('CascadePass123!');
  const userResult = usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, created_at, updated_at)
    VALUES ('cascade_candidate', ?, 'Cascade Student', 'member', 0, 1, datetime('now'), datetime('now'))
  `).run(hashed);
  const candidateId = Number(userResult.lastInsertRowid);

  // 3. Create a session for the candidate
  usersDb.prepare(`
    INSERT INTO sessions (id, user_id, created_at, expires_at, last_active_at)
    VALUES ('session_cascade_test_01', ?, datetime('now'), datetime('now', '+14 days'), datetime('now'))
  `).run(candidateId);

  // 4. Create bookmarks for the candidate
  usersDb.prepare(`
    INSERT INTO question_bookmarks (user_id, test_id, question_index, created_at)
    VALUES (?, 'TEST_CASC_1', 1, datetime('now')), (?, 'TEST_CASC_1', 2, datetime('now'))
  `).run(candidateId, candidateId);

  // 5. Create an attempt for the candidate
  const attemptResult = usersDb.prepare(`
    INSERT INTO attempts (user_id, test_id, test_version, mode, time_option, status, started_at, last_autosave_at, created_at)
    VALUES (?, 'TEST_CASC_1', 1, 'exam', 'standard', 'submitted', datetime('now'), datetime('now'), datetime('now'))
  `).run(candidateId);
  const attemptId = Number(attemptResult.lastInsertRowid);

  // 6. Create responses belonging to that attempt
  usersDb.prepare(`
    INSERT INTO attempt_responses (attempt_id, question_index, chosen_option, is_correct, status, section_name, subject, topic)
    VALUES (?, 1, 2, 1, 'answered', 'General', 'Quant', 'Arithmetic'),
           (?, 2, 3, 0, 'answered', 'General', 'Quant', 'Algebra')
  `).run(attemptId, attemptId);

  // Verify all rows exist before deletion
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM users WHERE id = ?').get(candidateId).c, 1);
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM sessions WHERE user_id = ?').get(candidateId).c, 1);
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM question_bookmarks WHERE user_id = ?').get(candidateId).c, 2);
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM attempts WHERE id = ?').get(attemptId).c, 1);
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM attempt_responses WHERE attempt_id = ?').get(attemptId).c, 2);

  // 7. Delete user from users table
  usersDb.prepare('DELETE FROM users WHERE id = ?').run(candidateId);

  // 8. Verify cascade deletion across all child tables
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM users WHERE id = ?').get(candidateId).c, 0, 'User row must be deleted');
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM sessions WHERE user_id = ?').get(candidateId).c, 0, 'Sessions must cascade delete');
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM question_bookmarks WHERE user_id = ?').get(candidateId).c, 0, 'Bookmarks must cascade delete');
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM attempts WHERE id = ?').get(attemptId).c, 0, 'Attempts must cascade delete');
  assert.strictEqual(usersDb.prepare('SELECT count(*) as c FROM attempt_responses WHERE attempt_id = ?').get(attemptId).c, 0, 'Attempt responses must cascade delete');
});
