const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Setup isolated test database for users
const testUsersDbPath = path.join(__dirname, 'test_users_attempts.db');
if (fs.existsSync(testUsersDbPath)) {
  fs.unlinkSync(testUsersDbPath);
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'exam_admin';
process.env.ADMIN_PASSWORD = 'AdminTestPassword@123';

const { usersDb, getContentDb } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');
const { seedAdmin } = require('../src/db/seed');
const app = require('../src/index');

let server;
let baseUrl;
let userACookie;
let userBCookie;
let userAId;
let userBId;
let adminCookie;
let sampleTestId;

test.before(async () => {
  await seedAdmin();

  // Create two distinct student users
  const hashA = await hashPassword('StudentAPass@123');
  const infoA = usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES ('student_a', ?, 'Student A', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(hashA);
  userAId = infoA.lastInsertRowid;

  const hashB = await hashPassword('StudentBPass@123');
  const infoB = usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES ('student_b', ?, 'Student B', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(hashB);
  userBId = infoB.lastInsertRowid;

  // Pick a real test ID from content.db
  const contentDb = getContentDb();
  const sampleTest = contentDb.prepare("SELECT id FROM tests WHERE is_current = 1 AND is_hidden = 0 AND total_questions = 25 AND playable_questions = 25 LIMIT 1").get();
  sampleTestId = sampleTest ? sampleTest.id : 'OLIVEBOARD_1380__the_solvers_Computer_Knowledge_1_13_20260524_080800_230473';

  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  // Login User A
  const resA = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'student_a', password: 'StudentAPass@123' },
  });
  userACookie = extractCookie(resA.setCookie);

  // Login User B
  const resB = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'student_b', password: 'StudentBPass@123' },
  });
  userBCookie = extractCookie(resB.setCookie);

  // Login Admin
  const resAdmin = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'exam_admin', password: 'AdminTestPassword@123' },
  });
  adminCookie = extractCookie(resAdmin.setCookie);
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
  let rawText = '';
  try {
    rawText = await res.text();
    data = JSON.parse(rawText);
  } catch {
    data = null;
  }

  return { status: res.status, headers: res.headers, setCookie, data, rawText };
}

test('1. Start Attempt & Resume Mechanism', async () => {
  // 1. User A starts attempt
  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: userACookie,
    body: { testId: sampleTestId },
  });
  assert.strictEqual(startRes.status, 201);
  assert.strictEqual(startRes.data.resumed, false);
  const attemptId = startRes.data.attemptId;
  assert.ok(attemptId > 0);

  // 2. Calling start again for the same test -> resumes existing attempt
  const resumeRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: userACookie,
    body: { testId: sampleTestId },
  });
  assert.strictEqual(resumeRes.status, 200);
  assert.strictEqual(resumeRes.data.resumed, true);
  assert.strictEqual(resumeRes.data.attemptId, attemptId);
});

test('2. ZERO Answer Leakage on Exam Endpoints (JSON grep test)', async () => {
  // Fetch attempt id for User A
  const activeRes = await makeRequest('/api/attempts/active', { cookie: userACookie });
  assert.strictEqual(activeRes.status, 200);
  const attemptId = activeRes.data.activeAttempt.id;

  // 1. Fetch questions payload
  const qRes = await makeRequest(`/api/attempts/${attemptId}/questions`, { cookie: userACookie });
  assert.strictEqual(qRes.status, 200);
  const jsonStr = qRes.rawText;

  // Strict grep assertion: The questions response MUST NOT contain any answer or solution keys
  const forbiddenPatterns = [
    'correct_option_id',
    'correct_option',
    'solution_html',
    'solution_en',
    'solution_hi',
    'answer_source',
    'explanation',
  ];

  for (const pat of forbiddenPatterns) {
    const regex = new RegExp(`"${pat}"\\s*:`, 'i');
    assert.strictEqual(
      regex.test(jsonStr),
      false,
      `SECURITY LEAK: Found forbidden key '${pat}' in /questions response!`
    );
  }

  // Verify questions and options are populated
  assert.ok(qRes.data.sections.length > 0);
  assert.ok(qRes.data.sections[0].questions.length > 0);
  const firstQ = qRes.data.sections[0].questions[0];
  assert.ok(firstQ.questionEn.length > 0 || firstQ.questionHi.length > 0);
  assert.ok(Array.isArray(firstQ.options));
  assert.ok(firstQ.options.length > 0);
});

test('3. Server-Authoritative Timer & Device Clock Immunity', async () => {
  const activeRes = await makeRequest('/api/attempts/active', { cookie: userACookie });
  const attemptId = activeRes.data.activeAttempt.id;
  const initialRemaining = activeRes.data.activeAttempt.secondsRemaining;

  // Wait 1 second on server
  await new Promise((r) => setTimeout(r, 1000));

  // Client requests autosave
  const autoRes = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: {
      responses: [{ questionIndex: 1, chosenOption: 1, status: 'answered', timeSpentDelta: 1 }],
      currentQuestionIdx: 1,
    },
  });
  assert.strictEqual(autoRes.status, 200);
  const newRemaining = autoRes.data.secondsRemaining;

  // Remaining time must have decremented on server
  assert.ok(
    newRemaining <= initialRemaining - 1,
    `Server remaining time should decrease monotonically. Initial: ${initialRemaining}, New: ${newRemaining}`
  );
});

test('4. Autosave Idempotency & State Resume Mid-Test', async () => {
  const activeRes = await makeRequest('/api/attempts/active', { cookie: userACookie });
  const attemptId = activeRes.data.activeAttempt.id;

  // Autosave question 1 and mark question 2
  const save1 = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: {
      responses: [
        { questionIndex: 1, chosenOption: 2, status: 'answered', timeSpentDelta: 10, visitCountDelta: 1 },
        { questionIndex: 2, chosenOption: null, status: 'marked', timeSpentDelta: 5, visitCountDelta: 1 },
      ],
      currentQuestionIdx: 2,
    },
  });
  assert.strictEqual(save1.status, 200);

  // Re-save identically (idempotent network retry)
  const retrySave = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: {
      responses: [
        { questionIndex: 1, chosenOption: 2, status: 'answered', timeSpentDelta: 0, visitCountDelta: 0 },
      ],
      currentQuestionIdx: 2,
    },
  });
  assert.strictEqual(retrySave.status, 200);

  // Simulate refresh: GET /api/attempts/:id
  const refreshRes = await makeRequest(`/api/attempts/${attemptId}`, { cookie: userACookie });
  assert.strictEqual(refreshRes.status, 200);
  assert.strictEqual(refreshRes.data.attempt.currentQuestionIdx, 2);
  assert.strictEqual(refreshRes.data.attempt.responses['1'].chosenOption, 2);
  assert.strictEqual(refreshRes.data.attempt.responses['1'].status, 'answered');
  assert.strictEqual(refreshRes.data.attempt.responses['2'].status, 'marked');
});

test('5. Strict Authorization: User A cannot read or write User B\'s attempt', async () => {
  // User B starts an attempt
  const startB = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: userBCookie,
    body: { testId: sampleTestId },
  });
  assert.strictEqual(startB.status, 201);
  const attemptBId = startB.data.attemptId;

  // 1. User A tries to GET User B's attempt -> 403 Forbidden
  const getB = await makeRequest(`/api/attempts/${attemptBId}`, { cookie: userACookie });
  assert.strictEqual(getB.status, 403);

  // 2. User A tries to PUT responses to User B's attempt -> 403 Forbidden
  const putB = await makeRequest(`/api/attempts/${attemptBId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: { responses: [{ questionIndex: 1, chosenOption: 4, status: 'answered' }] },
  });
  assert.strictEqual(putB.status, 403);

  // 3. User A tries to submit User B's attempt -> 403 Forbidden
  const submitB = await makeRequest(`/api/attempts/${attemptBId}/submit`, {
    method: 'POST',
    cookie: userACookie,
  });
  assert.strictEqual(submitB.status, 403);

  // 4. Admin tries to alter student responses -> 403 Forbidden
  const adminPut = await makeRequest(`/api/attempts/${attemptBId}/responses`, {
    method: 'PUT',
    cookie: adminCookie,
    body: { responses: [{ questionIndex: 1, chosenOption: 1, status: 'answered' }] },
  });
  assert.strictEqual(adminPut.status, 403);
});

test('6. Submit & Double-Submit Protection', async () => {
  const activeRes = await makeRequest('/api/attempts/active', { cookie: userACookie });
  const attemptId = activeRes.data.activeAttempt.id;

  // 1. Submit attempt
  const submitRes = await makeRequest(`/api/attempts/${attemptId}/submit`, {
    method: 'POST',
    cookie: userACookie,
  });
  assert.strictEqual(submitRes.status, 200);
  assert.strictEqual(submitRes.data.status, 'submitted');
  assert.ok(submitRes.data.totalScore !== undefined);

  // 2. Double-submit -> idempotent response
  const doubleRes = await makeRequest(`/api/attempts/${attemptId}/submit`, {
    method: 'POST',
    cookie: userACookie,
  });
  assert.strictEqual(doubleRes.status, 200);
  assert.strictEqual(doubleRes.data.alreadySubmitted, true);

  // 3. Post-submission write attempt -> 400 Bad Request
  const postSubmitWrite = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: { responses: [{ questionIndex: 1, chosenOption: 3, status: 'answered' }] },
  });
  assert.strictEqual(postSubmitWrite.status, 400);
});

test('7. Expired Attempt Auto-Finalize on Timeout', async () => {
  // Create an attempt for User A that has already passed deadline
  const now = new Date();
  const pastDeadline = new Date(now.getTime() - 10000); // 10 seconds ago

  const info = usersDb.prepare(`
    INSERT INTO attempts (
      user_id, test_id, test_version, mode, time_option, status,
      started_at, deadline, last_autosave_at, current_question_idx,
      max_possible_score, question_set_json, created_at
    ) VALUES (?, ?, 1, 'full', 'standard', 'in_progress', ?, ?, ?, 1, 50.0, '[]', ?)
  `).run(userAId, sampleTestId, pastDeadline.toISOString(), pastDeadline.toISOString(), pastDeadline.toISOString(), now.toISOString());
  const expiredAttemptId = info.lastInsertRowid;

  // Attempting to autosave after deadline + grace -> 410 Gone and auto-finalized
  const lateSave = await makeRequest(`/api/attempts/${expiredAttemptId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: { responses: [] },
  });
  assert.strictEqual(lateSave.status, 410);

  // Verify in DB that status is now 'auto_submitted'
  const row = usersDb.prepare('SELECT status, submitted_at FROM attempts WHERE id = ?').get(expiredAttemptId);
  assert.strictEqual(row.status, 'auto_submitted');
  assert.ok(row.submitted_at);
});

test('8. Concurrency Test: 7 Simulated Users Answering & Autosaving Simultaneously', async () => {
  // Create 7 distinct user accounts
  const cookies = [];
  const attemptIds = [];

  for (let i = 1; i <= 7; i++) {
    const uName = `concurrent_user_${i}`;
    const hash = await hashPassword('ConcurrentPass123!');
    usersDb.prepare(`
      INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
      VALUES (?, ?, ?, 'member', 0, 1, 0, datetime('now'), datetime('now'))
    `).run(uName, hash, `User ${i}`);

    const loginRes = await makeRequest('/api/auth/login', {
      method: 'POST',
      body: { username: uName, password: 'ConcurrentPass123!' },
    });
    const cookie = extractCookie(loginRes.setCookie);
    cookies.push(cookie);

    // Start attempt for each
    const startRes = await makeRequest('/api/attempts', {
      method: 'POST',
      cookie,
      body: { testId: sampleTestId },
    });
    assert.strictEqual(startRes.status, 201);
    attemptIds.push(startRes.data.attemptId);
  }

  // Simultaneously fire 10 concurrent autosaves per user (70 total concurrent requests)
  const tasks = [];
  for (let u = 0; u < 7; u++) {
    const cookie = cookies[u];
    const attemptId = attemptIds[u];
    for (let q = 1; q <= 10; q++) {
      tasks.push(
        makeRequest(`/api/attempts/${attemptId}/responses`, {
          method: 'PUT',
          cookie,
          body: {
            responses: [
              { questionIndex: q, chosenOption: (q % 4) + 1, status: 'answered', timeSpentDelta: 2, visitCountDelta: 1 },
            ],
            currentQuestionIdx: q,
          },
        })
      );
    }
  }

  const results = await Promise.all(tasks);

  // Every single concurrent request must succeed with 200 OK
  for (const res of results) {
    assert.strictEqual(res.status, 200, `Concurrent autosave failed with status ${res.status}`);
  }

  // Verify all 7 users' attempts stored responses correctly without loss
  for (let u = 0; u < 7; u++) {
    const attemptId = attemptIds[u];
    const savedResponses = usersDb.prepare(`
      SELECT COUNT(*) as count FROM attempt_responses
      WHERE attempt_id = ? AND status = 'answered'
    `).get(attemptId);
    assert.strictEqual(savedResponses.count, 10, `User ${u + 1} should have exactly 10 answered questions`);
  }
});

test('9. Sequence Number Deduplication (Retried Deltas Stay Idempotent)', async () => {
  // Start fresh attempt for User A
  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: userACookie,
    body: { testId: sampleTestId },
  });
  const attemptId = startRes.data.attemptId;

  // First request: seq = 101, timeSpentDelta = 15, visitCountDelta = 2, chosenOption = 3
  const res1 = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: {
      responses: [
        { questionIndex: 1, chosenOption: 3, status: 'answered', timeSpentDelta: 15, visitCountDelta: 2, seq: 101 },
      ],
      currentQuestionIdx: 1,
    },
  });
  assert.strictEqual(res1.status, 200);

  const row1 = usersDb.prepare('SELECT chosen_option, status, time_spent_seconds, visit_count, last_applied_seq FROM attempt_responses WHERE attempt_id = ? AND question_index = 1').get(attemptId);
  assert.strictEqual(row1.chosen_option, 3);
  assert.strictEqual(row1.status, 'answered');
  assert.strictEqual(row1.time_spent_seconds, 15);
  assert.strictEqual(row1.visit_count, 2);
  assert.strictEqual(row1.last_applied_seq, 101);

  // Network retry of the EXACT SAME PACKET: seq = 101, timeSpentDelta = 15, visitCountDelta = 2, chosenOption = 3
  const resRetry = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: {
      responses: [
        { questionIndex: 1, chosenOption: 3, status: 'answered', timeSpentDelta: 15, visitCountDelta: 2, seq: 101 },
      ],
      currentQuestionIdx: 1,
    },
  });
  assert.strictEqual(resRetry.status, 200);

  const rowRetry = usersDb.prepare('SELECT chosen_option, status, time_spent_seconds, visit_count, last_applied_seq FROM attempt_responses WHERE attempt_id = ? AND question_index = 1').get(attemptId);
  // Time and visit count MUST NOT be incremented again!
  assert.strictEqual(rowRetry.time_spent_seconds, 15, 'Retried packet must not double-count time_spent_seconds');
  assert.strictEqual(rowRetry.visit_count, 2, 'Retried packet must not double-count visit_count');
  assert.strictEqual(rowRetry.last_applied_seq, 101);

  // Newer packet: seq = 102, timeSpentDelta = 5, visitCountDelta = 1, chosenOption = 4
  const resNew = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: {
      responses: [
        { questionIndex: 1, chosenOption: 4, status: 'answered', timeSpentDelta: 5, visitCountDelta: 1, seq: 102 },
      ],
      currentQuestionIdx: 1,
    },
  });
  assert.strictEqual(resNew.status, 200);

  const rowNew = usersDb.prepare('SELECT chosen_option, status, time_spent_seconds, visit_count, last_applied_seq FROM attempt_responses WHERE attempt_id = ? AND question_index = 1').get(attemptId);
  assert.strictEqual(rowNew.chosen_option, 4);
  assert.strictEqual(rowNew.time_spent_seconds, 20, 'New packet with seq=102 must increment time_spent_seconds to 20');
  assert.strictEqual(rowNew.visit_count, 3, 'New packet with seq=102 must increment visit_count to 3');
  assert.strictEqual(rowNew.last_applied_seq, 102);
});

test('10. Autosave Latency Benchmark on 7 Concurrent Users (p50 / p95)', async () => {
  // Setup 7 users
  const cookies = [];
  const attemptIds = [];
  for (let i = 1; i <= 7; i++) {
    const uName = `benchmark_user_${i}`;
    const hash = await hashPassword('BenchPass123!');
    usersDb.prepare(`
      INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
      VALUES (?, ?, ?, 'member', 0, 1, 0, datetime('now'), datetime('now'))
    `).run(uName, hash, `Bench User ${i}`);

    const loginRes = await makeRequest('/api/auth/login', {
      method: 'POST',
      body: { username: uName, password: 'BenchPass123!' },
    });
    cookies.push(extractCookie(loginRes.setCookie));

    const startRes = await makeRequest('/api/attempts', {
      method: 'POST',
      cookie: cookies[cookies.length - 1],
      body: { testId: sampleTestId },
    });
    attemptIds.push(startRes.data.attemptId);
  }

  // Fire 15 autosaves per user in parallel waves (105 total calls)
  const latencies = [];
  const waves = 15;

  for (let w = 1; w <= waves; w++) {
    const wavePromises = [];
    for (let u = 0; u < 7; u++) {
      const cookie = cookies[u];
      const attemptId = attemptIds[u];
      const qIdx = (w % 20) + 1;
      const seq = w;

      const p = (async () => {
        const start = performance.now();
        const res = await makeRequest(`/api/attempts/${attemptId}/responses`, {
          method: 'PUT',
          cookie,
          body: {
            responses: [
              { questionIndex: qIdx, chosenOption: (qIdx % 4) + 1, status: 'answered', timeSpentDelta: 5, visitCountDelta: 1, seq },
            ],
            currentQuestionIdx: qIdx,
          },
        });
        const duration = performance.now() - start;
        assert.strictEqual(res.status, 200);
        return duration;
      })();
      wavePromises.push(p);
    }
    const waveResults = await Promise.all(wavePromises);
    latencies.push(...waveResults);
  }

  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.50)];
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  const max = latencies[latencies.length - 1];

  console.log(`\n--- 7-USER AUTOSAVE LATENCY REPORT (Total calls: ${latencies.length}) ---`);
  console.log(`p50 latency: ${p50.toFixed(2)} ms`);
  console.log(`p95 latency: ${p95.toFixed(2)} ms`);
  console.log(`Max latency: ${max.toFixed(2)} ms`);
  console.log('----------------------------------------------------------\n');

  assert.ok(p50 < 50, `p50 latency should be well under 50ms, got ${p50.toFixed(2)}ms`);
  assert.ok(p95 < 100, `p95 latency should be well under 100ms, got ${p95.toFixed(2)}ms`);
});
