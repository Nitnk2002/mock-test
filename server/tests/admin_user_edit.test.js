const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');

const testUsersDbPath = path.join(__dirname, 'test_users_admin_edit.db');
if (fs.existsSync(testUsersDbPath)) {
  try { fs.unlinkSync(testUsersDbPath); } catch {}
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'name_admin';
process.env.ADMIN_PASSWORD = 'NameAdminPassword@123';

const { usersDb } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');
const { seedAdmin } = require('../src/db/seed');
const app = require('../src/index');

let server;
let baseUrl;
let adminCookie;
let studentCookie;
let studentId;

function makeRequest(urlPath, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const reqOptions = {
      method: options.method || 'GET',
      headers: { ...(options.headers || {}) },
    };

    if (options.cookie) {
      reqOptions.headers['Cookie'] = options.cookie;
    }

    let bodyData = null;
    if (options.body) {
      bodyData = JSON.stringify(options.body);
      reqOptions.headers['Content-Type'] = 'application/json';
      reqOptions.headers['Content-Length'] = Buffer.byteLength(bodyData);
    }

    const req = http.request(url, reqOptions, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch { parsed = data; }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          data: parsed,
        });
      });
    });

    req.on('error', reject);
    if (bodyData) req.write(bodyData);
    req.end();
  });
}

test.before(async () => {
  await seedAdmin();
  const hash = await hashPassword('StudentPassword@123');
  const res = usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES (?, ?, ?, 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run('student_one', hash, 'Student One');
  studentId = res.lastInsertRowid;

  // Add another student for uniqueness test
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES (?, ?, ?, 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run('student_two', hash, 'Student Two');

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  baseUrl = `http://localhost:${port}`;

  // Log in admin
  const adminLogin = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'name_admin', password: 'NameAdminPassword@123' },
  });
  assert.strictEqual(adminLogin.status, 200);
  adminCookie = adminLogin.headers['set-cookie'][0].split(';')[0];

  // Log in student
  const studentLogin = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'student_one', password: 'StudentPassword@123' },
  });
  assert.strictEqual(studentLogin.status, 200);
  studentCookie = studentLogin.headers['set-cookie'][0].split(';')[0];
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (fs.existsSync(testUsersDbPath)) {
    try { fs.unlinkSync(testUsersDbPath); } catch {}
  }
});

test('1. Student cannot edit user names (HTTP 403 Forbidden)', async () => {
  const res = await makeRequest(`/api/admin/users/${studentId}`, {
    method: 'PATCH',
    cookie: studentCookie,
    body: { displayName: 'Hacked Name' },
  });
  assert.strictEqual(res.status, 403);
});

test('2. Display name validation: length bounds and HTML escaping', async () => {
  // Too short (< 2 chars)
  const shortRes = await makeRequest(`/api/admin/users/${studentId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { displayName: 'A' },
  });
  assert.strictEqual(shortRes.status, 400);

  // Too long (> 40 chars)
  const longRes = await makeRequest(`/api/admin/users/${studentId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { displayName: 'A'.repeat(45) },
  });
  assert.strictEqual(longRes.status, 400);

  // HTML escaping
  const xssRes = await makeRequest(`/api/admin/users/${studentId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { displayName: '<b>John</b> & <script>' },
  });
  assert.strictEqual(xssRes.status, 200);
  assert.strictEqual(xssRes.data.user.display_name, '&lt;b&gt;John&lt;/b&gt; &amp; &lt;script&gt;');
});

test('3. Uniqueness conflict (case-insensitive) rejected with 409', async () => {
  const conflictRes = await makeRequest(`/api/admin/users/${studentId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { displayName: 'student two' }, // Same as student_two (case-insensitive)
  });
  assert.strictEqual(conflictRes.status, 409);
  assert.ok(conflictRes.data.error.includes('already in use'));
});

test('4. Unicode & Hindi display name support and audit logging', async () => {
  const hindiName = 'रोहित शर्मा (Rohit)';
  const updateRes = await makeRequest(`/api/admin/users/${studentId}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { displayName: hindiName },
  });
  assert.strictEqual(updateRes.status, 200);
  assert.strictEqual(updateRes.data.user.display_name, hindiName);

  // Verify audit log in name_change_logs
  const auditLogs = usersDb.prepare('SELECT * FROM name_change_logs WHERE user_id = ?').all(studentId);
  assert.ok(auditLogs.length >= 1);
  const latestLog = auditLogs[auditLogs.length - 1];
  assert.strictEqual(latestLog.new_name, hindiName);
  assert.strictEqual(latestLog.changed_by, 1); // admin user id
});

test('5. New display name appears immediately in admin list and /api/auth/me', async () => {
  const meRes = await makeRequest('/api/auth/me', { cookie: studentCookie });
  assert.strictEqual(meRes.status, 200);
  assert.strictEqual(meRes.data.user.displayName, 'रोहित शर्मा (Rohit)');

  const listRes = await makeRequest('/api/admin/users', { cookie: adminCookie });
  assert.strictEqual(listRes.status, 200);
  const foundUser = listRes.data.users.find(u => u.id === studentId);
  assert.ok(foundUser);
  assert.strictEqual(foundUser.display_name, 'रोहित शर्मा (Rohit)');
});
