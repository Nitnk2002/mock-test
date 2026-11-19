const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Setup isolated test database for users
const testUsersDbPath = path.join(__dirname, 'test_users_analytics.db');
if (fs.existsSync(testUsersDbPath)) {
  try { fs.unlinkSync(testUsersDbPath); } catch {}
}
process.env.NODE_ENV = 'test';
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'analytics_admin';
process.env.ADMIN_PASSWORD = 'AnalyticsAdminPassword@123';

const { usersDb, getContentDb } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');
const { seedAdmin } = require('../src/db/seed');
const { computePercentile, computeStreaks, getISTDateString, sanitizeCsvCell } = require('../src/services/analytics');
const app = require('../src/index');

let server;
let baseUrl;
let adminCookie;
let student1Cookie;
let student2Cookie;
let student1Id;
let student2Id;
let adminId;

function makeRequest(urlPath, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const reqOptions = {
      method: options.method || 'GET',
      headers: {
        ...(options.headers || {}),
      },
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
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        let parsed = null;
        try {
          parsed = JSON.parse(data);
        } catch (e) {
          parsed = data;
        }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          data: parsed,
          setCookie: res.headers['set-cookie'],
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

  // Create two student accounts
  const hash = await hashPassword('StudentPassword@123');
  const now = new Date().toISOString();

  const insertUser = usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES (?, ?, ?, 'member', 0, 1, 0, ?, ?)
  `);

  const u1 = insertUser.run('student_one', hash, 'Student One', now, now);
  student1Id = u1.lastInsertRowid;

  const u2 = insertUser.run('student_two', hash, 'Student Two', now, now);
  student2Id = u2.lastInsertRowid;

  const adminRow = usersDb.prepare('SELECT id FROM users WHERE username = ?').get('analytics_admin');
  adminId = adminRow.id;

  // Start HTTP server on dynamic port
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;

  // Log in admin
  const loginAdmin = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'analytics_admin', password: 'AnalyticsAdminPassword@123' },
  });
  adminCookie = loginAdmin.setCookie ? loginAdmin.setCookie[0].split(';')[0] : '';

  // Log in student 1
  const loginS1 = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'student_one', password: 'StudentPassword@123' },
  });
  student1Cookie = loginS1.setCookie ? loginS1.setCookie[0].split(';')[0] : '';

  // Log in student 2
  const loginS2 = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'student_two', password: 'StudentPassword@123' },
  });
  student2Cookie = loginS2.setCookie ? loginS2.setCookie[0].split(';')[0] : '';
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (fs.existsSync(testUsersDbPath)) {
    try { fs.unlinkSync(testUsersDbPath); } catch {}
  }
});

test('1. Unit: Mid-rank percentile formula with 1, 2, 3, and 7 users and ties', async () => {
  // If N < 3 active peers, returns null ("not enough data")
  assert.strictEqual(computePercentile([80], 80), null, 'N=1 must return null (not enough data)');
  assert.strictEqual(computePercentile([60, 90], 60), null, 'N=2 must return null (not enough data)');
  assert.strictEqual(computePercentile([80, 80], 80), null, 'N=2 must return null (not enough data)');

  // N = 3 users: scores [50, 70, 90]
  // Candidate with 50: strictlyBelow=0, ties=1 => 0.5 / 3 = 16.66% => 16.7%
  assert.strictEqual(computePercentile([50, 70, 90], 50), 16.7);
  // Candidate with 70: strictlyBelow=1, ties=1 => 1.5 / 3 = 50.0%
  assert.strictEqual(computePercentile([50, 70, 90], 70), 50.0);
  // Candidate with 90: strictlyBelow=2, ties=1 => 2.5 / 3 = 83.33% => 83.3%
  assert.strictEqual(computePercentile([50, 70, 90], 90), 83.3);

  // 7 users cohort: [40, 50, 60, 70, 70, 80, 90]
  // Candidate with 70: strictlyBelow=3 (40,50,60), ties=2 => (3 + 1.0) / 7 = 4 / 7 = 57.14...% => 57.1%
  const scores7 = [40, 50, 60, 70, 70, 80, 90];
  assert.strictEqual(computePercentile(scores7, 70), 57.1);
  // Candidate with 90 (topper): strictlyBelow=6, ties=1 => 6.5 / 7 = 92.9%
  assert.strictEqual(computePercentile(scores7, 90), 92.9);
  // Candidate with 40 (lowest): strictlyBelow=0, ties=1 => 0.5 / 7 = 7.1%
  assert.strictEqual(computePercentile(scores7, 40), 7.1);
});

test('2. Unit: Streak computation in Asia/Kolkata timezone', async () => {
  const todayIST = getISTDateString();
  const yesterdayDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const dayBeforeDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

  const mockAttempts = [
    { submitted_at: dayBeforeDate.toISOString() },
    { submitted_at: yesterdayDate.toISOString() },
    { submitted_at: new Date().toISOString() },
  ];

  const { currentStreak, bestStreak, activeDaysCount } = computeStreaks(mockAttempts);
  assert.strictEqual(currentStreak, 3, 'Streak should be 3 continuous days');
  assert.strictEqual(bestStreak, 3, 'Best streak should be 3');
  assert.strictEqual(activeDaysCount, 3, 'Active days count should be 3');

  // Gapped attempt (day 1 and day 3, missing day 2)
  const gappedAttempts = [
    { submitted_at: dayBeforeDate.toISOString() },
    { submitted_at: new Date().toISOString() },
  ];
  const gapped = computeStreaks(gappedAttempts);
  assert.strictEqual(gapped.currentStreak, 1, 'Current streak should reset to 1');
  assert.strictEqual(gapped.bestStreak, 1, 'Best streak should be 1');
  assert.strictEqual(gapped.activeDaysCount, 2, 'Active days count should be 2');
});

test('3. Unit: CSV Injection Sanitizer escapes dangerous characters', async () => {
  assert.strictEqual(sanitizeCsvCell('=1+1'), "'=1+1");
  assert.strictEqual(sanitizeCsvCell('+cmd|...'), "'+cmd|...");
  assert.strictEqual(sanitizeCsvCell('-20'), "'-20");
  assert.strictEqual(sanitizeCsvCell('@SUM(...)'), "'@SUM(...)");
  assert.strictEqual(sanitizeCsvCell('\tTabLeading'), "'\tTabLeading");
  assert.strictEqual(sanitizeCsvCell('\rReturnLeading'), "'\rReturnLeading");
  assert.strictEqual(sanitizeCsvCell('Normal Text'), 'Normal Text');
  assert.strictEqual(sanitizeCsvCell('Text with, comma'), '"Text with, comma"');
  assert.strictEqual(sanitizeCsvCell('Text with "quotes"'), '"Text with ""quotes"""');
});

test('4. Security & RBAC: 401 unauthenticated and 403 student access on admin endpoints', async () => {
  // 401 Unauthenticated
  const unauthMe = await makeRequest('/api/analytics/me');
  assert.strictEqual(unauthMe.status, 401);

  const unauthLeaderboard = await makeRequest('/api/analytics/leaderboard');
  assert.strictEqual(unauthLeaderboard.status, 401);

  const unauthAdminDash = await makeRequest('/api/admin/dashboard');
  assert.strictEqual(unauthAdminDash.status, 401);

  const unauthExportAttempts = await makeRequest('/api/admin/export/attempts.csv');
  assert.strictEqual(unauthExportAttempts.status, 401);

  // 403 Forbidden for Student on Admin endpoints
  const studentDash = await makeRequest('/api/admin/dashboard', { cookie: student1Cookie });
  assert.strictEqual(studentDash.status, 403, 'Student should receive 403 on admin dashboard');

  const studentExportAttempts = await makeRequest('/api/admin/export/attempts.csv', { cookie: student1Cookie });
  assert.strictEqual(studentExportAttempts.status, 403, 'Student should receive 403 on attempts.csv export');

  const studentExportResponses = await makeRequest('/api/admin/export/responses.csv', { cookie: student1Cookie });
  assert.strictEqual(studentExportResponses.status, 403, 'Student should receive 403 on responses.csv export');

  // 200 OK for Student on Analytics endpoints
  const studentMe = await makeRequest('/api/analytics/me', { cookie: student1Cookie });
  assert.strictEqual(studentMe.status, 200);

  const studentBoard = await makeRequest('/api/analytics/leaderboard', { cookie: student1Cookie });
  assert.strictEqual(studentBoard.status, 200);

  const studentCompare = await makeRequest('/api/analytics/me-vs-group', { cookie: student1Cookie });
  assert.strictEqual(studentCompare.status, 200);
});

test('5. End-to-End: Seed crafted attempts and verify analytics, leaderboard, and retakes', async () => {
  // Let's seed 3 tests for Student 1 and 3 tests for Student 2
  const insertAttempt = usersDb.prepare(`
    INSERT INTO attempts (
      user_id, test_id, test_version, mode, time_option, started_at, submitted_at,
      question_set_json, status, current_question_idx,
      total_score, max_possible_score, correct_count, incorrect_count, unattempted_count,
      positive_marks, negative_marks_total, accuracy_pct, time_taken_seconds, last_autosave_at, created_at
    ) VALUES (
      ?, ?, 1, 'full', 'standard', ?, ?,
      '[]', 'submitted', 1,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?
    )
  `);

  const insertResponse = usersDb.prepare(`
    INSERT INTO attempt_responses (
      attempt_id, question_index, section_name, subject, topic,
      chosen_option, is_correct, status, time_spent_seconds, visit_count
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, 'answered', ?, 1
    )
  `);

  const now = new Date();
  const dateStr = now.toISOString();

  // Test 1: MOCK_A
  // Student 1: Score 80/100, Accuracy 80%, Time 1200s
  const a1 = insertAttempt.run(student1Id, 'MOCK_A', dateStr, dateStr, 80, 100, 40, 10, 0, 80, 0, 80.0, 1200, dateStr, dateStr);
  const a1Id = a1.lastInsertRowid;
  for (let q = 0; q < 5; q++) {
    insertResponse.run(a1Id, q, 'General Intelligence', 'Reasoning', 'Analogy', 1, 1, 30);
  }

  // Student 2: Score 70/100, Accuracy 70%, Time 1500s
  const a2 = insertAttempt.run(student2Id, 'MOCK_A', dateStr, dateStr, 70, 100, 35, 15, 0, 70, 0, 70.0, 1500, dateStr, dateStr);
  const a2Id = a2.lastInsertRowid;
  for (let q = 0; q < 5; q++) {
    insertResponse.run(a2Id, q, 'General Intelligence', 'Reasoning', 'Analogy', q % 2 === 0 ? 1 : 2, q % 2 === 0 ? 1 : 0, 40);
  }

  // Test 2: MOCK_B
  // Student 1: Score 90/100, Accuracy 90%, Time 1000s
  insertAttempt.run(student1Id, 'MOCK_B', dateStr, dateStr, 90, 100, 45, 5, 0, 90, 0, 90.0, 1000, dateStr, dateStr);
  // Student 2: Score 90/100, Accuracy 90%, Time 1100s
  insertAttempt.run(student2Id, 'MOCK_B', dateStr, dateStr, 90, 100, 45, 5, 0, 90, 0, 90.0, 1100, dateStr, dateStr);

  // Test 3: MOCK_C
  // Student 1: Score 85/100, Accuracy 85%, Time 1100s
  insertAttempt.run(student1Id, 'MOCK_C', dateStr, dateStr, 85, 100, 42, 8, 0, 85, 0, 85.0, 1100, dateStr, dateStr);
  // Student 2: Score 80/100, Accuracy 80%, Time 1200s
  insertAttempt.run(student2Id, 'MOCK_C', dateStr, dateStr, 80, 100, 40, 10, 0, 80, 0, 80.0, 1200, dateStr, dateStr);

  // Verification 1: Student 1 Personal Analytics
  const resS1 = await makeRequest('/api/analytics/me', { cookie: student1Cookie });
  assert.strictEqual(resS1.status, 200);
  assert.strictEqual(resS1.data.summary.testsCompleted, 3);
  assert.strictEqual(resS1.data.summary.totalTimePracticedSeconds, 1200 + 1000 + 1100);
  assert.strictEqual(resS1.data.subjects.length > 0, true);
  assert.strictEqual(resS1.data.subjects[0].subject, 'Reasoning');
  assert.strictEqual(resS1.data.subjects[0].hasEnoughData, true, '5 questions >= 5 should flag hasEnoughData=true');

  // Verification 2: Group Leaderboard with min_tests=3
  // Student 1: avg % = (80 + 90 + 85) / 300 = 255 / 300 = 85.0%, time = 3300s
  // Student 2: avg % = (70 + 90 + 80) / 300 = 240 / 300 = 80.0%, time = 3800s
  const resBoard = await makeRequest('/api/analytics/leaderboard?min_tests=3', { cookie: student1Cookie });
  assert.strictEqual(resBoard.status, 200);
  const board = resBoard.data.leaderboard;
  assert.strictEqual(board.length, 2);
  assert.strictEqual(board[0].displayName, 'Student One');
  assert.strictEqual(board[0].rank, 1);
  assert.strictEqual(board[0].avgPercentage, 85.0);
  assert.strictEqual(board[1].displayName, 'Student Two');
  assert.strictEqual(board[1].rank, 2);
  assert.strictEqual(board[1].avgPercentage, 80.0);

  // Verification 3: Retake does NOT inflate group stats or duplicate best attempt
  // Student 2 retakes MOCK_A and gets a LOWER score (50/100)
  insertAttempt.run(student2Id, 'MOCK_A', dateStr, dateStr, 50, 100, 25, 25, 0, 50, 0, 50.0, 900, dateStr, dateStr);
  const resBoardAfterLower = await makeRequest('/api/analytics/leaderboard?min_tests=3', { cookie: student1Cookie });
  const cand2Lower = resBoardAfterLower.data.leaderboard.find((c) => c.displayName === 'Student Two');
  assert.strictEqual(cand2Lower.avgPercentage, 80.0, 'Retake with lower score should NOT change best attempt avg %');

  // Student 2 retakes MOCK_A and gets a HIGHER score (95/100, 1000s)
  insertAttempt.run(student2Id, 'MOCK_A', dateStr, dateStr, 95, 100, 48, 2, 0, 95, 0, 95.0, 1000, dateStr, dateStr);
  const resBoardAfterHigher = await makeRequest('/api/analytics/leaderboard?min_tests=3', { cookie: student1Cookie });
  const cand2Higher = resBoardAfterHigher.data.leaderboard.find((c) => c.displayName === 'Student Two');
  // New best: (95 + 90 + 80) / 300 = 265 / 300 = 88.33%
  assert.strictEqual(cand2Higher.avgPercentage, 88.33, 'Higher retake should replace previous best attempt');
  assert.strictEqual(cand2Higher.rank, 1, 'Student Two should now be rank 1');

  // Verification 4: ZERO private identity leakage (no userId, user_id, username, email)
  for (const entry of resBoardAfterHigher.data.leaderboard) {
    assert.strictEqual(entry.userId, undefined, 'Leaderboard must not contain userId');
    assert.strictEqual(entry.user_id, undefined, 'Leaderboard must not contain user_id');
    assert.strictEqual(entry.username, undefined, 'Leaderboard must not contain username');
    assert.strictEqual(entry.email, undefined, 'Leaderboard must not contain email');
    assert.strictEqual(typeof entry.displayName, 'string');
    assert.strictEqual(typeof entry.isMe, 'boolean');
  }

  // Verification 5: Per-Mock Leaderboard for MOCK_A
  const resMockBoard = await makeRequest('/api/analytics/leaderboard/MOCK_A', { cookie: student1Cookie });
  assert.strictEqual(resMockBoard.status, 200);
  assert.strictEqual(resMockBoard.data.leaderboard.length, 2);
  assert.strictEqual(resMockBoard.data.leaderboard[0].displayName, 'Student Two');
  assert.strictEqual(resMockBoard.data.leaderboard[0].total_score, 95);
  for (const m of resMockBoard.data.leaderboard) {
    assert.strictEqual(m.user_id, undefined, 'Per-mock leaderboard must not leak user_id');
    assert.strictEqual(m.userId, undefined, 'Per-mock leaderboard must not leak userId');
    assert.strictEqual(typeof m.isMe, 'boolean');
  }
});

test('6. Admin Intelligence & CSV Export Verification (UTF-8 BOM & Hindi Support)', async () => {
  // Insert a student with Hindi display name and special formula characters to verify escaping
  const hash = await hashPassword('HindiStudentPass@123');
  const now = new Date().toISOString();
  const uHindi = usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES ('hindi_user', ?, 'राहुल शर्मा', 'member', 0, 1, 0, ?, ?)
  `).run(hash, now, now);

  const attHindi = usersDb.prepare(`
    INSERT INTO attempts (
      user_id, test_id, test_version, mode, time_option, started_at, submitted_at,
      question_set_json, status, current_question_idx,
      total_score, max_possible_score, correct_count, incorrect_count, unattempted_count,
      positive_marks, negative_marks_total, accuracy_pct, time_taken_seconds, last_autosave_at, created_at
    ) VALUES (
      ?, 'HINDI_MOCK_1', 1, 'full', 'standard', ?, ?,
      '[]', 'submitted', 1,
      120, 200, 60, 20, 20,
      120, 0, 75.0, 3200, ?, ?
    )
  `).run(uHindi.lastInsertRowid, now, now, now, now);

  // Insert response with formula injection attempt
  usersDb.prepare(`
    INSERT INTO attempt_responses (
      attempt_id, question_index, section_name, subject, topic,
      chosen_option, is_correct, status, time_spent_seconds, visit_count
    ) VALUES (
      ?, 1, 'General Intelligence', 'Reasoning', ?,
      1, 1, 'answered', 45, 1
    )
  `).run(attHindi.lastInsertRowid, "=cmd|' /C calc'!A0");

  // Test Admin Dashboard
  const resDash = await makeRequest('/api/admin/dashboard', { cookie: adminCookie });
  assert.strictEqual(resDash.status, 200);
  assert.strictEqual(resDash.data.users.length >= 3, true);
  assert.strictEqual(typeof resDash.data.coverage.distinctAttemptedMocks, 'number');
  assert.strictEqual(Array.isArray(resDash.data.questionDifficulty.mostMissed), true);
  assert.strictEqual(Array.isArray(resDash.data.questionDifficulty.mostSkipped), true);

  // Test Attempts CSV Export
  const resCsvAttempts = await makeRequest('/api/admin/export/attempts.csv', { cookie: adminCookie });
  assert.strictEqual(resCsvAttempts.status, 200);
  assert.strictEqual(resCsvAttempts.headers['content-type'], 'text/csv; charset=utf-8');
  assert.strictEqual(resCsvAttempts.data.startsWith('\uFEFF'), true, 'CSV must start with UTF-8 BOM');
  assert.strictEqual(resCsvAttempts.data.includes('राहुल शर्मा'), true, 'CSV must preserve Hindi Unicode names');
  assert.strictEqual(resCsvAttempts.data.includes('password'), false, 'CSV must not contain passwords');
  assert.strictEqual(resCsvAttempts.data.includes('hash'), false, 'CSV must not contain password hashes');

  // Test Responses CSV Export
  const resCsvResponses = await makeRequest('/api/admin/export/responses.csv', { cookie: adminCookie });
  assert.strictEqual(resCsvResponses.status, 200);
  assert.strictEqual(resCsvResponses.headers['content-type'], 'text/csv; charset=utf-8');
  assert.strictEqual(resCsvResponses.data.startsWith('\uFEFF'), true, 'Responses CSV must start with UTF-8 BOM');
  assert.strictEqual(resCsvResponses.data.includes('राहुल शर्मा'), true, 'Responses CSV must preserve Hindi Unicode names');
  assert.strictEqual(resCsvResponses.data.includes("'=cmd|"), true, 'CSV injection formula must be safely prefixed with single quote');
  assert.strictEqual(resCsvResponses.data.includes('password'), false, 'CSV must not contain credentials');
});

test('7. Performance Benchmark: 7 users x 200 attempts x 100 responses (20,000 response rows)', async () => {
  // Seed 5 additional users to simulate a full 7-candidate cohort
  const hash = await hashPassword('CohortPass@123');
  const now = new Date().toISOString();
  const insertUser = usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES (?, ?, ?, 'member', 0, 1, 0, ?, ?)
  `);

  const cohortIds = [student1Id, student2Id];
  for (let i = 3; i <= 7; i++) {
    const u = insertUser.run(`student_${i}`, hash, `Student ${i}`, now, now);
    cohortIds.push(u.lastInsertRowid);
  }

  // Insert 200 total attempts and 100 response rows per attempt = 20,000 response rows
  const insertAttemptBench = usersDb.prepare(`
    INSERT INTO attempts (
      user_id, test_id, test_version, mode, time_option, started_at, submitted_at,
      question_set_json, status, current_question_idx,
      total_score, max_possible_score, correct_count, incorrect_count, unattempted_count,
      positive_marks, negative_marks_total, accuracy_pct, time_taken_seconds, last_autosave_at, created_at
    ) VALUES (
      ?, ?, 1, 'full', 'standard', ?, ?,
      '[]', 'submitted', 1,
      ?, 200, 70, 20, 10,
      140, 10, 77.7, ?, ?, ?
    )
  `);

  const insertRespBench = usersDb.prepare(`
    INSERT INTO attempt_responses (
      attempt_id, question_index, section_name, subject, topic,
      chosen_option, is_correct, status, time_spent_seconds, visit_count
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, 'answered', ?, 1
    )
  `);

  const subjects = ['Reasoning', 'General Awareness', 'Quantitative Aptitude', 'English Comprehension'];
  const topics = ['Analogy', 'History', 'Arithmetic', 'Vocabulary', 'Algebra', 'Current Affairs'];

  const insertTx = usersDb.transaction(() => {
    for (let a = 0; a < 200; a++) {
      const uId = cohortIds[a % cohortIds.length];
      const tId = `BENCH_TEST_${a % 25}`;
      const score = 100 + (a % 80);
      const timeSec = 1800 + (a * 10);
      const attInfo = insertAttemptBench.run(uId, tId, now, now, score, timeSec, now, now);
      const attId = attInfo.lastInsertRowid;

      // 100 questions per attempt
      for (let q = 0; q < 100; q++) {
        const subj = subjects[q % subjects.length];
        const top = topics[q % topics.length];
        const isCorrect = (q % 3 === 0) ? 1 : 0;
        const opt = (q % 4) + 1;
        insertRespBench.run(attId, q, `Section ${Math.floor(q / 25) + 1}`, subj, top, opt, isCorrect, 35);
      }
    }
  });
  insertTx();

  // Verify total populated responses in users.db
  const totalResponsesInDb = usersDb.prepare('SELECT count(*) as c FROM attempt_responses').get().c;
  assert.ok(totalResponsesInDb >= 20000, `Expected >= 20,000 response rows, found ${totalResponsesInDb}`);

  // Benchmark 1: Group Leaderboard
  const startLeaderboard = performance.now();
  const resBoard = await makeRequest('/api/analytics/leaderboard?min_tests=1', { cookie: student1Cookie });
  const durationLeaderboard = performance.now() - startLeaderboard;
  assert.strictEqual(resBoard.status, 200);
  assert.ok(durationLeaderboard < 200, `Leaderboard query took ${durationLeaderboard.toFixed(2)}ms, expected < 200ms`);

  // Benchmark 2: Me vs Group Benchmarks
  const startCompare = performance.now();
  const resCompare = await makeRequest('/api/analytics/me-vs-group', { cookie: student1Cookie });
  const durationCompare = performance.now() - startCompare;
  assert.strictEqual(resCompare.status, 200);
  assert.ok(durationCompare < 200, `Me-vs-Group query took ${durationCompare.toFixed(2)}ms, expected < 200ms`);

  // Benchmark 3: Student Personal Analytics Dashboard
  const startStudentMe = performance.now();
  const resStudentMe = await makeRequest('/api/analytics/me', { cookie: student1Cookie });
  const durationStudentMe = performance.now() - startStudentMe;
  assert.strictEqual(resStudentMe.status, 200);
  assert.ok(durationStudentMe < 200, `Student Dashboard query took ${durationStudentMe.toFixed(2)}ms, expected < 200ms`);

  // Benchmark 4: Admin Intelligence Dashboard
  const startAdmin = performance.now();
  const resAdmin = await makeRequest('/api/admin/dashboard', { cookie: adminCookie });
  const durationAdmin = performance.now() - startAdmin;
  assert.strictEqual(resAdmin.status, 200);
  assert.ok(durationAdmin < 200, `Admin dashboard query took ${durationAdmin.toFixed(2)}ms, expected < 200ms`);

  console.log(`\n  ⚡ Realistic Performance Benchmark (7 Users x 200 Attempts x 100 Responses = ${totalResponsesInDb} rows):`);
  console.log(`     - Group Leaderboard:             ${durationLeaderboard.toFixed(2)} ms`);
  console.log(`     - Me vs Group Benchmarks:        ${durationCompare.toFixed(2)} ms`);
  console.log(`     - Student Dashboard (/me):       ${durationStudentMe.toFixed(2)} ms`);
  console.log(`     - Admin Intelligence Dashboard:  ${durationAdmin.toFixed(2)} ms\n`);
});
