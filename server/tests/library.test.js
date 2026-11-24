const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Setup isolated test database for users
const testUsersDbPath = path.join(__dirname, 'test_users_library.db');
if (fs.existsSync(testUsersDbPath)) {
  fs.unlinkSync(testUsersDbPath);
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'lib_admin';
process.env.ADMIN_PASSWORD = 'AdminTestPassword@123';

const { usersDb, getContentDb } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');
const { seedAdmin } = require('../src/db/seed');
const app = require('../src/index');

let server;
let baseUrl;
let adminCookie;
let studentCookie;
let studentUserId;

test.before(async () => {
  await seedAdmin();

  // Create student user
  const studentHash = await hashPassword('StudentPass123!');
  const info = usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES ('lib_student', ?, 'Library Student', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(studentHash);
  studentUserId = info.lastInsertRowid;

  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  // Login as admin
  const adminRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'lib_admin', password: 'AdminTestPassword@123' },
  });
  adminCookie = extractCookie(adminRes.setCookie);

  // Login as student
  const studentRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'lib_student', password: 'StudentPass123!' },
  });
  studentCookie = extractCookie(studentRes.setCookie);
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

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return null;
  const match = setCookieHeader.match(/mocktest_session=([^;]+)/);
  return match ? `mocktest_session=${match[1]}` : null;
}

async function makeRequest(endpoint, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = cookie;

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

  return { status: res.status, headers: res.headers, setCookie, data };
}

test('1. Unauthenticated request to /api/tests returns 401', async () => {
  const res = await makeRequest('/api/tests');
  assert.strictEqual(res.status, 401);
});

test('2. Pagination boundaries & fast query execution (<< 200 ms)', async () => {
  // Warm up SQLite cache
  await makeRequest('/api/tests?page=1&limit=5', { cookie: studentCookie });

  // Page 1
  const res1 = await makeRequest('/api/tests?page=1&limit=24', { cookie: studentCookie });
  assert.strictEqual(res1.status, 200);
  assert.strictEqual(res1.data.tests.length, 24);
  assert.strictEqual(res1.data.pagination.page, 1);
  assert.strictEqual(res1.data.pagination.limit, 24);
  assert.ok(res1.data.pagination.total > 2000, 'Total non-hidden tests should be > 2000');
  assert.ok(res1.data.queryTimeMs < 200, `Query time (${res1.data.queryTimeMs} ms) should be well under 200 ms`);

  // Verify questions array is NOT returned
  assert.strictEqual(res1.data.tests[0].questions, undefined, 'Must not return question rows in library metadata');
  // Verify playable counts are returned
  assert.ok(res1.data.tests[0].playableQuestions > 0);
  assert.ok(res1.data.tests[0].playableMarks > 0);

  // Page 2
  const res2 = await makeRequest('/api/tests?page=2&limit=24', { cookie: studentCookie });
  assert.strictEqual(res2.status, 200);
  assert.strictEqual(res2.data.tests.length, 24);
  assert.notStrictEqual(res1.data.tests[0].id, res2.data.tests[0].id, 'Page 2 tests should differ from Page 1');

  // Out-of-bounds page
  const resEmpty = await makeRequest('/api/tests?page=9999&limit=24', { cookie: studentCookie });
  assert.strictEqual(resEmpty.status, 200);
  assert.strictEqual(resEmpty.data.tests.length, 0);
  assert.strictEqual(resEmpty.data.pagination.page, 9999);
});

test('3. Category & Test Type Filters', async () => {
  // Filter category: SSC CGL
  const cglRes = await makeRequest('/api/tests?category=SSC%20CGL&limit=24', { cookie: studentCookie });
  assert.strictEqual(cglRes.status, 200);
  assert.ok(cglRes.data.tests.length > 0);
  for (const t of cglRes.data.tests) {
    assert.strictEqual(t.category, 'SSC CGL');
  }

  // Filter test_type: previous_year
  const pypRes = await makeRequest('/api/tests?test_type=previous_year&limit=24', { cookie: studentCookie });
  assert.strictEqual(pypRes.status, 200);
  assert.ok(pypRes.data.tests.length > 0);
  for (const t of pypRes.data.tests) {
    assert.strictEqual(t.testType, 'previous_year');
  }
});

test('4. Language & Subject Filters', async () => {
  // Filter language: bilingual
  const biRes = await makeRequest('/api/tests?language=bilingual&limit=24', { cookie: studentCookie });
  assert.strictEqual(biRes.status, 200);
  assert.ok(biRes.data.tests.length > 0);

  // Filter subject: Quantitative Aptitude
  const subjRes = await makeRequest('/api/tests?subject=Quantitative%20Aptitude&limit=24', { cookie: studentCookie });
  assert.strictEqual(subjRes.status, 200);
  assert.ok(subjRes.data.tests.length > 0);
  for (const t of subjRes.data.tests) {
    assert.strictEqual(t.subject, 'Quantitative Aptitude');
  }
});

test('5. Search Filter', async () => {
  const searchRes = await makeRequest('/api/tests?search=Tier-2&limit=24', { cookie: studentCookie });
  assert.strictEqual(searchRes.status, 200);
  assert.ok(searchRes.data.tests.length > 0);
  for (const t of searchRes.data.tests) {
    const match = t.title.toLowerCase().includes('tier-2') ||
                  (t.exam && t.exam.toLowerCase().includes('tier-2')) ||
                  (t.topic && t.topic.toLowerCase().includes('tier-2'));
    assert.ok(match, `Test '${t.title}' should match search term 'Tier-2'`);
  }
});

test('6. Role-Based Hidden Test Visibility & Admin Unhide Toggle', async () => {
  // 1. Student NEVER sees hidden tests even when requesting hidden=true
  const studentHiddenRes = await makeRequest('/api/tests?hidden=true', { cookie: studentCookie });
  assert.strictEqual(studentHiddenRes.status, 200);
  // Student gets 0 hidden tests because backend forces is_hidden = 0 for non-admins
  assert.strictEqual(studentHiddenRes.data.tests.length, 0);

  // 2. Admin can view hidden tests
  const adminHiddenRes = await makeRequest('/api/tests?hidden=true', { cookie: adminCookie });
  assert.strictEqual(adminHiddenRes.status, 200);
  assert.strictEqual(adminHiddenRes.data.pagination.total, 78, 'Admin should see exactly 78 hidden tests (39 baseline + 39 RBE)');
  const targetHiddenTestId = adminHiddenRes.data.tests[0].id;

  // 3. Admin unhides the test via PATCH /api/tests/:id/visibility
  const unhideRes = await makeRequest(`/api/tests/${targetHiddenTestId}/visibility`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { isHidden: false },
  });
  assert.strictEqual(unhideRes.status, 200);
  assert.strictEqual(unhideRes.data.isHidden, false);

  // 4. Now student CAN see this previously hidden test
  const studentCheck = await makeRequest(`/api/tests?search=${encodeURIComponent(targetHiddenTestId)}`, {
    cookie: studentCookie,
  });
  assert.strictEqual(studentCheck.status, 200);
  assert.ok(studentCheck.data.tests.some((t) => t.id === targetHiddenTestId), 'Unhidden test should now appear for student');

  // 5. Admin hides it back
  const rehideRes = await makeRequest(`/api/tests/${targetHiddenTestId}/visibility`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { isHidden: true },
  });
  assert.strictEqual(rehideRes.status, 200);
});

test('7. Filter "not attempted yet" vs "attempted" & Attempt Badges', async () => {
  // Pick a test ID from library
  const listRes = await makeRequest('/api/tests?page=1&limit=5', { cookie: studentCookie });
  const sampleTest = listRes.data.tests[0];
  const sampleTestId = sampleTest.id;

  // Before attempt: sampleTest has attempted: false
  assert.strictEqual(sampleTest.badges.attempted, false);
  assert.strictEqual(sampleTest.attempt, null);

  // Insert a mock completed attempt for student in users.db
  const now = new Date().toISOString();
  usersDb.prepare(`
    INSERT INTO attempts (
      user_id, test_id, test_version, mode, time_option, status,
      started_at, last_autosave_at, submitted_at,
      total_score, max_possible_score, created_at
    ) VALUES (?, ?, 1, 'full', 'standard', 'submitted', ?, ?, ?, 135.5, 200.0, ?)
  `).run(studentUserId, sampleTestId, now, now, now, now);

  // 1. Fetch library with attempted=true -> sampleTest MUST be returned
  const attemptedOnly = await makeRequest('/api/tests?attempted=true', { cookie: studentCookie });
  assert.strictEqual(attemptedOnly.status, 200);
  assert.ok(attemptedOnly.data.tests.some((t) => t.id === sampleTestId));
  const returnedAttempt = attemptedOnly.data.tests.find((t) => t.id === sampleTestId);
  assert.strictEqual(returnedAttempt.badges.attempted, true);
  assert.strictEqual(returnedAttempt.attempt.bestScore, 135.5);
  assert.strictEqual(returnedAttempt.attempt.maxMarks, 200.0);

  // 2. Fetch library with attempted=false ("not attempted yet") -> sampleTest MUST be excluded
  const unattemptedOnly = await makeRequest('/api/tests?attempted=false', { cookie: studentCookie });
  assert.strictEqual(unattemptedOnly.status, 200);
  assert.ok(!unattemptedOnly.data.tests.some((t) => t.id === sampleTestId), 'Attempted test must be excluded when attempted=false');
});

test('8. Filter metadata endpoint /api/tests/filters', async () => {
  const res = await makeRequest('/api/tests/filters', { cookie: studentCookie });
  assert.strictEqual(res.status, 200);
  assert.ok(Array.isArray(res.data.categories));
  assert.ok(Array.isArray(res.data.testTypes));
  assert.ok(Array.isArray(res.data.subjects));
  assert.ok(res.data.categories.length > 0);
  assert.ok(res.data.testTypes.length > 0);
  assert.ok(res.data.subjects.length > 0);
});
