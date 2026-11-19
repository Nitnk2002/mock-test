const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Setup isolated test database for users
const testUsersDbPath = path.join(__dirname, 'test_users_result.db');
if (fs.existsSync(testUsersDbPath)) {
  try { fs.unlinkSync(testUsersDbPath); } catch {}
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'result_admin';
process.env.ADMIN_PASSWORD = 'ResultAdminPassword@123';

const { usersDb, getContentDb } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');
const { seedAdmin } = require('../src/db/seed');
const app = require('../src/index');

let server;
let baseUrl;
let userACookie;
let userBCookie;
let sampleTestId;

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

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  const first = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  return first.split(';')[0];
}

test.before(async () => {
  await seedAdmin();

  // Create User A
  const hashA = await hashPassword('UserAPassword@123');
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES ('result_user_a', ?, 'User A', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(hashA);

  // Create User B
  const hashB = await hashPassword('UserBPassword@123');
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES ('result_user_b', ?, 'User B', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(hashB);

  const contentDb = getContentDb();
  const sampleTest = contentDb.prepare("SELECT id FROM tests WHERE is_current = 1 AND is_hidden = 0 AND total_questions >= 25 LIMIT 1").get();
  sampleTestId = sampleTest.id;

  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });

  const loginA = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'result_user_a', password: 'UserAPassword@123' },
  });
  userACookie = extractCookie(loginA.setCookie);

  const loginB = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'result_user_b', password: 'UserBPassword@123' },
  });
  userBCookie = extractCookie(loginB.setCookie);
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  try { usersDb.close(); } catch {}
  try {
    if (fs.existsSync(testUsersDbPath)) {
      fs.unlinkSync(testUsersDbPath);
    }
  } catch {}
});

test('1. Candidate Attempt History (GET /api/attempts)', async () => {
  // Start attempt for User A
  const startA = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: userACookie,
    body: { testId: sampleTestId },
  });
  assert.strictEqual(startA.status, 201);
  const attemptAId = startA.data.attemptId;

  // Unauthenticated request should fail with 401
  const unauth = await makeRequest('/api/attempts');
  assert.strictEqual(unauth.status, 401);

  // User A history
  const historyA = await makeRequest('/api/attempts', { cookie: userACookie });
  assert.strictEqual(historyA.status, 200);
  assert.strictEqual(historyA.data.attempts.length, 1);
  assert.strictEqual(historyA.data.attempts[0].id, attemptAId);
  assert.ok(historyA.data.attempts[0].testTitle);
  assert.strictEqual(historyA.data.pagination.total, 1);

  // User B history must be empty (isolation)
  const historyB = await makeRequest('/api/attempts', { cookie: userBCookie });
  assert.strictEqual(historyB.status, 200);
  assert.strictEqual(historyB.data.attempts.length, 0);
  assert.strictEqual(historyB.data.pagination.total, 0);
});

test('2. Scorecard & Result Availability (GET /api/attempts/:id/result)', async () => {
  // User A has active in-progress attempt
  const activeRes = await makeRequest('/api/attempts/active', { cookie: userACookie });
  const attemptId = activeRes.data.activeAttempt.id;

  // A. Accessing result while IN PROGRESS must return 409 Conflict
  const inProgressResult = await makeRequest(`/api/attempts/${attemptId}/result`, { cookie: userACookie });
  assert.strictEqual(inProgressResult.status, 409, 'In-progress attempt cannot view result');

  // Answer 2 questions: one correct, one wrong
  const contentDb = getContentDb();
  const q1 = contentDb.prepare('SELECT correct_option_id, marks, negative_marks FROM questions WHERE test_id = ? AND question_index = 1').get(sampleTestId);
  const correctOpt = Number(q1.correct_option_id);
  const wrongOpt = correctOpt === 1 ? 2 : 1;

  await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: {
      responses: [
        { questionIndex: 1, chosenOption: correctOpt, status: 'answered', timeSpentDelta: 10, visitCountDelta: 1, seq: 1 },
        { questionIndex: 2, chosenOption: wrongOpt, status: 'answered', timeSpentDelta: 15, visitCountDelta: 1, seq: 2 },
      ],
      currentQuestionIdx: 3,
    },
  });

  // Submit attempt
  const submitRes = await makeRequest(`/api/attempts/${attemptId}/submit`, {
    method: 'POST',
    cookie: userACookie,
  });
  assert.strictEqual(submitRes.status, 200);

  // B. User B trying to access User A result must return 403 Forbidden
  const forbiddenRes = await makeRequest(`/api/attempts/${attemptId}/result`, { cookie: userBCookie });
  assert.strictEqual(forbiddenRes.status, 403, 'User B must be forbidden from accessing User A result');

  // C. User A accessing submitted result must return 200 with full metrics
  const resultRes = await makeRequest(`/api/attempts/${attemptId}/result`, { cookie: userACookie });
  assert.strictEqual(resultRes.status, 200);
  const data = resultRes.data;

  assert.strictEqual(data.attemptId, attemptId);
  assert.strictEqual(data.correctCount, 1);
  assert.strictEqual(data.incorrectCount, 1);
  assert.strictEqual(data.attemptedCount, 2);
  assert.strictEqual(data.accuracy, 50.0);
  assert.ok(data.totalTimeUsed >= 0);
  assert.ok(data.sections.length > 0);
  assert.ok(data.benchmark.totalAttempts >= 1);
});

test('3. Question Review with Keys & Explanations (GET /api/attempts/:id/review)', async () => {
  // Start and keep an in-progress attempt for User B
  const startB = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: userBCookie,
    body: { testId: sampleTestId },
  });
  const attemptBId = startB.data.attemptId;

  // A. Accessing review while in progress must return 409 (zero answer leakage)
  const leakCheck = await makeRequest(`/api/attempts/${attemptBId}/review`, { cookie: userBCookie });
  assert.strictEqual(leakCheck.status, 409, 'Cannot review questions while test is in progress');

  // B. User A's submitted attempt: User B trying to view it gets 403 Forbidden
  const historyA = await makeRequest('/api/attempts', { cookie: userACookie });
  const attemptAId = historyA.data.attempts[0].id;

  const forbiddenReview = await makeRequest(`/api/attempts/${attemptAId}/review`, { cookie: userBCookie });
  assert.strictEqual(forbiddenReview.status, 403);

  // C. User A reviewing submitted attempt gets questions, solutions, and keys
  const reviewRes = await makeRequest(`/api/attempts/${attemptAId}/review`, { cookie: userACookie });
  assert.strictEqual(reviewRes.status, 200);
  assert.ok(reviewRes.data.questions.length > 0);
  assert.strictEqual(reviewRes.data.summary.correct, 1);
  assert.strictEqual(reviewRes.data.summary.wrong, 1);

  const q1Review = reviewRes.data.questions.find((q) => q.index === 1);
  assert.strictEqual(q1Review.isCorrect, 1);
  assert.ok(q1Review.correctOptionId !== null);
  assert.ok(q1Review.userSelectedOption !== null);
  assert.ok(q1Review.solutionHtml !== undefined);

  // D. Filter test: filter=correct
  const correctFilterRes = await makeRequest(`/api/attempts/${attemptAId}/review?filter=correct`, { cookie: userACookie });
  assert.strictEqual(correctFilterRes.status, 200);
  assert.strictEqual(correctFilterRes.data.total, 1);
  assert.strictEqual(correctFilterRes.data.questions[0].isCorrect, 1);

  // E. Filter test: filter=wrong
  const wrongFilterRes = await makeRequest(`/api/attempts/${attemptAId}/review?filter=wrong`, { cookie: userACookie });
  assert.strictEqual(wrongFilterRes.status, 200);
  assert.strictEqual(wrongFilterRes.data.total, 1);
  assert.strictEqual(wrongFilterRes.data.questions[0].isCorrect, 0);

  // F. Filter test: filter=skipped
  const skippedFilterRes = await makeRequest(`/api/attempts/${attemptAId}/review?filter=skipped`, { cookie: userACookie });
  assert.strictEqual(skippedFilterRes.status, 200);
  for (const q of skippedFilterRes.data.questions) {
    assert.strictEqual(q.isCorrect, null);
  }
});
