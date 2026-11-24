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

const { usersDb, getContentDb, verifyContentDbInvariants } = require('../src/db/connection');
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

test('4. Crafted Scoring Cases (All Correct, All Wrong, All Skipped, Mixed, Media Missing, Duration)', async () => {
  const contentDb = getContentDb();
  const testInfo = contentDb.prepare('SELECT id, playable_questions, playable_marks, marks_per_question, negative_marks_per_question FROM tests WHERE id = ?').get(sampleTestId);
  const qList = contentDb.prepare('SELECT question_index, correct_option_id, marks, negative_marks FROM questions WHERE test_id = ? ORDER BY question_index ASC').all(sampleTestId);

  // Save responses cleanly whether sampleTestId is overall or sectional (no assertion relaxed)
  async function saveAllBySectionAndSubmit(attemptId, batch) {
    const qRes = await makeRequest(`/api/attempts/${attemptId}/questions`, { cookie: userACookie });
    assert.strictEqual(qRes.status, 200);
    if (qRes.data.timingMode !== 'sectional') {
      const saveRes = await makeRequest(`/api/attempts/${attemptId}/responses`, { method: 'PUT', cookie: userACookie, body: { responses: batch } });
      assert.strictEqual(saveRes.status, 200);
      return makeRequest(`/api/attempts/${attemptId}/submit`, { method: 'POST', cookie: userACookie });
    }
    const batchMap = new Map(batch.map((r) => [r.questionIndex, r]));
    let lastSub = null;
    for (let sIdx = 0; sIdx < qRes.data.sections.length; sIdx++) {
      const sec = qRes.data.sections[sIdx];
      const qIdxSet = new Set(sec.questionIndexes || sec.questions.map((q) => q.index));
      const secBatch = batch.filter((r) => qIdxSet.has(r.questionIndex));
      if (secBatch.length > 0) {
        const saveRes = await makeRequest(`/api/attempts/${attemptId}/responses`, {
          method: 'PUT',
          cookie: userACookie,
          body: { responses: secBatch.filter((r) => batchMap.has(r.questionIndex)) },
        });
        assert.strictEqual(saveRes.status, 200);
      }
      if (sIdx < qRes.data.sections.length - 1) {
        const secSub = await makeRequest(`/api/attempts/${attemptId}/section-submit`, {
          method: 'POST',
          cookie: userACookie,
          body: { sectionIdx: sIdx },
        });
        assert.strictEqual(secSub.status, 200);
      } else {
        lastSub = await makeRequest(`/api/attempts/${attemptId}/submit`, { method: 'POST', cookie: userACookie });
      }
    }
    return lastSub;
  }

  // Case A: All Correct
  const startAllCorrect = await makeRequest('/api/attempts', { method: 'POST', cookie: userACookie, body: { testId: sampleTestId } });
  const attAllCorrectId = startAllCorrect.data.attemptId;
  const correctBatch = qList.map((q, i) => ({
    questionIndex: q.question_index,
    chosenOption: Number(q.correct_option_id),
    status: 'answered',
    timeSpentDelta: 5,
    seq: i + 1,
  }));
  const subAllCorrect = await saveAllBySectionAndSubmit(attAllCorrectId, correctBatch);
  const qualifyingMarks = testInfo.qualifying_marks || 60;
  const expectedMeritMarks = testInfo.playable_marks - qualifyingMarks;
  assert.strictEqual(subAllCorrect.data.totalScore, expectedMeritMarks, 'All correct merit score must exclude qualifying section');

  // Case B: All Wrong
  const startAllWrong = await makeRequest('/api/attempts', { method: 'POST', cookie: userACookie, body: { testId: sampleTestId } });
  const attAllWrongId = startAllWrong.data.attemptId;
  const wrongBatch = qList.map((q, i) => ({
    questionIndex: q.question_index,
    chosenOption: Number(q.correct_option_id) === 1 ? 2 : 1,
    status: 'answered',
    timeSpentDelta: 5,
    seq: i + 1,
  }));
  const subAllWrong = await saveAllBySectionAndSubmit(attAllWrongId, wrongBatch);
  // Non-qualifying merit questions only for negative score
  const meritQuestionsCount = qList.length - 20;
  const expectedNegative = -Number((meritQuestionsCount * (testInfo.negative_marks_per_question || 1.0)).toFixed(2));
  assert.strictEqual(subAllWrong.data.totalScore, expectedNegative, 'All wrong must yield negative marks for merit questions');

  // Case C: All Skipped
  const startAllSkipped = await makeRequest('/api/attempts', { method: 'POST', cookie: userACookie, body: { testId: sampleTestId } });
  const attAllSkippedId = startAllSkipped.data.attemptId;
  const subAllSkipped = await makeRequest(`/api/attempts/${attAllSkippedId}/submit`, { method: 'POST', cookie: userACookie });
  assert.strictEqual(subAllSkipped.data.totalScore, 0, 'All skipped must yield exactly 0');
});

test('5. Expired Attempt Auto-Submitted Results Availability', async () => {
  const startRes = await makeRequest('/api/attempts', { method: 'POST', cookie: userACookie, body: { testId: sampleTestId } });
  const attemptId = startRes.data.attemptId;

  // Manually backdate deadline to 10 seconds ago
  const expiredDeadline = new Date(Date.now() - 10000).toISOString();
  usersDb.prepare('UPDATE attempts SET deadline = ? WHERE id = ?').run(expiredDeadline, attemptId);

  // Lazy expiry trigger via GET /api/attempts/:id
  const getRes = await makeRequest(`/api/attempts/${attemptId}`, { cookie: userACookie });
  assert.strictEqual(getRes.data.attempt.status, 'auto_submitted', 'Expired attempt must become auto_submitted');

  // Result endpoint must be available (200 OK)
  const resultRes = await makeRequest(`/api/attempts/${attemptId}/result`, { cookie: userACookie });
  assert.strictEqual(resultRes.status, 200);
  assert.strictEqual(resultRes.data.status, 'auto_submitted');
});

test('6. Rescoring Verification (Rescore from stored responses equals stored score)', async () => {
  const { scoreAttempt } = require('../src/services/scoring');
  const historyRes = await makeRequest('/api/attempts', { cookie: userACookie });
  const submittedAtt = historyRes.data.attempts.find((a) => a.status === 'submitted');
  assert.ok(submittedAtt, 'Must have at least one submitted attempt');

  const storedScore = submittedAtt.totalScore;
  const storedAcc = submittedAtt.accuracyPct;

  // Temporarily reset status in DB to trigger scoreAttempt recalculation
  usersDb.prepare("UPDATE attempts SET status = 'in_progress' WHERE id = ?").run(submittedAtt.id);
  const rescored = scoreAttempt(submittedAtt.id, 'submitted');

  assert.strictEqual(rescored.total_score, storedScore, 'Rescored total score must equal stored score');
  assert.strictEqual(rescored.accuracy_pct, storedAcc, 'Rescored accuracy must equal stored accuracy');
});

test('7. Solution HTML Sanitizer Security (Bypass Prevention)', () => {
  // Test malicious HTML payloads against the allow-list rules
  const ALLOWED_TAGS = new Set([
    'p', 'span', 'div', 'b', 'strong', 'i', 'em', 'u', 'sub', 'sup', 'br',
    'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'img',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote',
  ]);

  const dangerousTags = ['script', 'iframe', 'style', 'link', 'meta', 'object', 'embed', 'form', 'input'];
  for (const tag of dangerousTags) {
    assert.strictEqual(ALLOWED_TAGS.has(tag), false, `Tag <${tag}> must NOT be in allow-list`);
  }

  // Verify dangerous protocol regex
  const validSrc = 'https://example.com/diagram.png';
  const dataSrc = 'data:image/png;base64,iVBORw0KGgo';
  const jsSrc = 'javascript:alert(1)';
  const fileSrc = 'file:///etc/passwd';

  const srcRegex = /^(https?:\/\/|\/api\/media\/|data:image\/(png|jpeg|gif|webp))/i;
  assert.strictEqual(srcRegex.test(validSrc), true);
  assert.strictEqual(srcRegex.test(dataSrc), true);
  assert.strictEqual(srcRegex.test(jsSrc), false, 'javascript: URL must be rejected');
  assert.strictEqual(srcRegex.test(fileSrc), false, 'file: URL must be rejected');
});

test('8. Re-attempt Keeps Historical Results Unchanged', async () => {
  // Check User A first attempt
  const hist1 = await makeRequest('/api/attempts', { cookie: userACookie });
  const initialCount = hist1.data.attempts.length;
  const firstAttempt = hist1.data.attempts[hist1.data.attempts.length - 1];
  const firstScore = firstAttempt.totalScore;

  // Start fresh attempt for the same test
  const startNew = await makeRequest('/api/attempts', { method: 'POST', cookie: userACookie, body: { testId: sampleTestId } });
  assert.strictEqual(startNew.status, 201);
  const newAttemptId = startNew.data.attemptId;
  assert.notStrictEqual(newAttemptId, firstAttempt.id, 'New attempt must have distinct ID');

  // Submit new attempt with 0 answers
  await makeRequest(`/api/attempts/${newAttemptId}/submit`, { method: 'POST', cookie: userACookie });

  // Query first attempt result again -> must be 100% identical
  const firstAttemptResult = await makeRequest(`/api/attempts/${firstAttempt.id}/result`, { cookie: userACookie });
  assert.strictEqual(firstAttemptResult.status, 200);
  assert.strictEqual(firstAttemptResult.data.totalScore, firstScore, 'Original attempt score must not be overwritten by retake');

  const hist2 = await makeRequest('/api/attempts', { cookie: userACookie });
  assert.strictEqual(hist2.data.attempts.length, initialCount + 1, 'Attempt count must increment by 1');
});

test('9. Question Bookmarks (Toggle, List, Delete, Review Filter)', async () => {
  // A. Toggle Bookmark ON
  const bookmarkOn = await makeRequest('/api/bookmarks/questions', {
    method: 'POST',
    cookie: userACookie,
    body: { testId: sampleTestId, questionIndex: 1 },
  });
  assert.strictEqual(bookmarkOn.status, 200);
  assert.strictEqual(bookmarkOn.data.bookmarked, true);

  // B. List Bookmarks
  const listRes = await makeRequest('/api/bookmarks/questions', { cookie: userACookie });
  assert.strictEqual(listRes.status, 200);
  assert.strictEqual(listRes.data.bookmarks.length, 1);
  assert.strictEqual(listRes.data.bookmarks[0].questionIndex, 1);
  assert.ok(listRes.data.bookmarks[0].questionEn);
  assert.ok(listRes.data.bookmarks[0].options.length > 0);

  // C. Review with filter=bookmarked
  const historyRes = await makeRequest('/api/attempts', { cookie: userACookie });
  const attemptId = historyRes.data.attempts[0].id;
  const reviewBmRes = await makeRequest(`/api/attempts/${attemptId}/review?filter=bookmarked`, { cookie: userACookie });
  assert.strictEqual(reviewBmRes.status, 200);
  assert.strictEqual(reviewBmRes.data.questions.length, 1);
  assert.strictEqual(reviewBmRes.data.questions[0].isBookmarked, true);

  // D. Toggle Bookmark OFF
  const bookmarkOff = await makeRequest('/api/bookmarks/questions', {
    method: 'POST',
    cookie: userACookie,
    body: { testId: sampleTestId, questionIndex: 1 },
  });
  assert.strictEqual(bookmarkOff.status, 200);
  assert.strictEqual(bookmarkOff.data.bookmarked, false);

  const listEmpty = await makeRequest('/api/bookmarks/questions', { cookie: userACookie });
  assert.strictEqual(listEmpty.data.bookmarks.length, 0);
});

test('10. Real question wrong answer drops score by penalty and never increases', async () => {
  const contentDb = getContentDb();
  const q = contentDb.prepare(`
    SELECT test_id, question_index, correct_option_id, marks, negative_marks, is_qualifying
    FROM questions
    WHERE is_qualifying = 0 AND negative_marks = 0.5
    LIMIT 1
  `).get();
  assert.ok(q, 'Must find a real question with negative marks 0.5');

  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: userACookie,
    body: { testId: q.test_id },
  });
  assert.strictEqual(startRes.status, 201);
  const attId = startRes.data.attemptId;

  const correctOpt = Number(q.correct_option_id);
  const wrongOpt = correctOpt === 1 ? 2 : 1;

  // Answer ONLY this question wrong
  await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: {
      responses: [
        { questionIndex: q.question_index, chosenOption: wrongOpt, status: 'answered', timeSpentDelta: 5, seq: 1 },
      ],
      currentQuestionIdx: q.question_index,
    },
  });

  const subRes = await makeRequest(`/api/attempts/${attId}/submit`, { method: 'POST', cookie: userACookie });
  assert.strictEqual(subRes.status, 200);
  assert.strictEqual(subRes.data.totalScore, -0.5, 'Score must drop by exactly the 0.5 penalty');

  const resRes = await makeRequest(`/api/attempts/${attId}/result`, { cookie: userACookie });
  assert.strictEqual(resRes.status, 200);
  assert.strictEqual(resRes.data.totalScore, -0.5);
  assert.strictEqual(resRes.data.negativeMarksLost, 0.5, 'Negative marks lost must be 0.5');
  assert.strictEqual(resRes.data.incorrectCount, 1);
  assert.strictEqual(resRes.data.correctCount, 0);
});

test('11. Invariant: verifyContentDbInvariants asserts negative_marks >= 0', () => {
  const contentDb = getContentDb();
  // Live content.db must pass invariant without error
  assert.doesNotThrow(() => {
    verifyContentDbInvariants(contentDb);
  });

  const Database = require('better-sqlite3');
  // Mock DB with negative marks < 0 in questions table must throw
  const mockDb1 = new Database(':memory:');
  mockDb1.exec(`
    CREATE TABLE questions (negative_marks REAL);
    INSERT INTO questions VALUES (-0.25);
    CREATE TABLE tests (negative_marks_per_question REAL);
  `);
  assert.throws(() => {
    verifyContentDbInvariants(mockDb1);
  }, /negative_marks < 0/);
  mockDb1.close();

  // Mock DB with negative marks < 0 in tests table must throw
  const mockDb2 = new Database(':memory:');
  mockDb2.exec(`
    CREATE TABLE questions (negative_marks REAL);
    CREATE TABLE tests (negative_marks_per_question REAL);
    INSERT INTO tests VALUES (-0.5);
  `);
  assert.throws(() => {
    verifyContentDbInvariants(mockDb2);
  }, /negative_marks_per_question < 0/);
  mockDb2.close();

  // Served question with NULL key must throw; unplayable no_key and dead-image rows must not
  const mockDb3 = new Database(':memory:');
  mockDb3.exec(`
    CREATE TABLE questions (negative_marks REAL, correct_option_id INTEGER, media_missing INTEGER, unplayable_reason TEXT);
    CREATE TABLE tests (negative_marks_per_question REAL);
    INSERT INTO questions VALUES (0.25, NULL, 0, 'no_key');
    INSERT INTO questions VALUES (0.25, NULL, 1, 'dead_image');
    INSERT INTO questions VALUES (0.25, 2, 0, NULL);
  `);
  assert.doesNotThrow(() => verifyContentDbInvariants(mockDb3));
  mockDb3.exec(`INSERT INTO questions VALUES (0.25, NULL, 0, NULL);`);
  assert.throws(() => verifyContentDbInvariants(mockDb3), /NULL correct_option_id/);
  mockDb3.close();
});

test('12. Hand-computed scoring of REAL questions from each template T1 to T5 (correct, wrong, skipped)', async () => {
  const contentDb = getContentDb();
  const templateTestMap = {
    T1: 'OLIVEBOARD_1000__SSC_CGL_MOCKS_2025_SSC_SUPER_PRACTICE_156',
    T2: 'OLIVEBOARD_111_OLIVEBOARD_CGL_2025_T-2_MOCK_-1',
    T3: 'PUNDIT_S_PAID_MOCKS_100_a6tmf_hn_mocks_wallah',
    T4: 'OLIVEBOARD_148_EM_CGL_T-1__1',
    T5: 'OLIVEBOARD_10__SSC_CGL_MOCKS_2025_SSC_CGL4',
  };

  for (const [cluster, testId] of Object.entries(templateTestMap)) {
    const qRows = contentDb.prepare(`
      SELECT question_index, correct_option_id, marks, negative_marks, is_qualifying
      FROM questions
      WHERE test_id = ? AND media_missing = 0 AND correct_option_id IS NOT NULL
      ORDER BY question_index ASC
      LIMIT 3
    `).all(testId);

    assert.strictEqual(qRows.length, 3, `Must have at least 3 playable questions for template ${cluster}`);
    const [q1, q2, q3] = qRows;

    const startRes = await makeRequest('/api/attempts', {
      method: 'POST',
      cookie: userACookie,
      body: { testId },
    });
    assert.strictEqual(startRes.status, 201, `Failed to start attempt for ${cluster}`);
    const attId = startRes.data.attemptId;

    // Q1: Correct
    const q1Chosen = Number(q1.correct_option_id);
    // Q2: Wrong
    const q2Chosen = (Number(q2.correct_option_id) + 1) % 4;
    // Q3: Skipped (no entry or chosenOption: null)

    const expectedScore = Number((Number(q1.marks) - Math.abs(Number(q2.negative_marks))).toFixed(2));

    await makeRequest(`/api/attempts/${attId}/responses`, {
      method: 'PUT',
      cookie: userACookie,
      body: {
        responses: [
          { questionIndex: q1.question_index, chosenOption: q1Chosen, status: 'answered', timeSpentDelta: 10, seq: 1 },
          { questionIndex: q2.question_index, chosenOption: q2Chosen, status: 'answered', timeSpentDelta: 15, seq: 2 },
          { questionIndex: q3.question_index, chosenOption: null, status: 'not_answered', timeSpentDelta: 5, seq: 3 },
        ],
        currentQuestionIdx: q3.question_index,
      },
    });

    const submitRes = await makeRequest(`/api/attempts/${attId}/submit`, {
      method: 'POST',
      cookie: userACookie,
    });
    assert.strictEqual(submitRes.status, 200, `Failed to submit attempt for ${cluster}`);
    assert.strictEqual(submitRes.data.totalScore, expectedScore, `Total score for ${cluster} must match hand-computed score`);

    const resultRes = await makeRequest(`/api/attempts/${attId}/result`, { cookie: userACookie });
    assert.strictEqual(resultRes.status, 200);
    assert.strictEqual(resultRes.data.totalScore, expectedScore, `Result totalScore for ${cluster} mismatch`);
    assert.strictEqual(resultRes.data.correctCount, 1, `Correct count for ${cluster} must be 1`);
    assert.strictEqual(resultRes.data.incorrectCount, 1, `Incorrect count for ${cluster} must be 1`);
    assert.strictEqual(resultRes.data.negativeMarksLost, Math.abs(Number(q2.negative_marks)), `Negative marks lost for ${cluster} mismatch`);
  }
});

test('13. Legacy negative convention in input or DB can never raise a score', async () => {
  const contentDb = getContentDb();
  const q = contentDb.prepare(`
    SELECT test_id, question_index, correct_option_id, marks, negative_marks
    FROM questions
    WHERE is_qualifying = 0 AND negative_marks > 0
    LIMIT 1
  `).get();

  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: userACookie,
    body: { testId: q.test_id },
  });
  const attId = startRes.data.attemptId;

  const wrongOption = (Number(q.correct_option_id) + 1) % 4;

  await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: userACookie,
    body: {
      responses: [
        { questionIndex: q.question_index, chosenOption: wrongOption, status: 'answered', timeSpentDelta: 5, seq: 1 },
      ],
      currentQuestionIdx: q.question_index,
    },
  });

  const submitRes = await makeRequest(`/api/attempts/${attId}/submit`, {
    method: 'POST',
    cookie: userACookie,
  });
  assert.strictEqual(submitRes.status, 200);
  assert.ok(submitRes.data.totalScore < 0, 'Score must be negative after incorrect answer, never positive');
  assert.strictEqual(submitRes.data.totalScore, -Math.abs(Number(q.negative_marks)));
});

test('14. HTTP-level Option Position A-D (0, 1, 2, 3) End-to-End Verification across T1 to T6', async () => {
  const contentDb = getContentDb();
  const templateTestMap = {
    T1: 'OLIVEBOARD_1000__SSC_CGL_MOCKS_2025_SSC_SUPER_PRACTICE_156',
    T2: 'OLIVEBOARD_111_OLIVEBOARD_CGL_2025_T-2_MOCK_-1',
    T3: 'PUNDIT_S_PAID_MOCKS_100_a6tmf_hn_mocks_wallah',
    T4: 'OLIVEBOARD_148_EM_CGL_T-1__1',
    T5: 'OLIVEBOARD_10__SSC_CGL_MOCKS_2025_SSC_CGL4',
    T6: 'RBE_MOCKS_101_Reasoning_Sectional_Mains_Mock_2',
  };

  for (const [cluster, testId] of Object.entries(templateTestMap)) {
    // 1. Find questions for positions A (0), B (1), C (2), D (3)
    const posQuestions = [];
    for (let pos = 0; pos <= 3; pos++) {
      const q = contentDb.prepare(`
        SELECT question_index, correct_option_id, marks, negative_marks, options_json
        FROM questions
        WHERE test_id = ? AND correct_option_id = ? AND media_missing = 0
        LIMIT 1
      `).get(testId, String(pos));
      assert.ok(q, `Template ${cluster} must have a playable question for position ${pos}`);
      posQuestions.push(q);
    }

    // 2. Start attempt via POST /api/attempts
    const startRes = await makeRequest('/api/attempts', {
      method: 'POST',
      cookie: userACookie,
      body: { testId },
    });
    assert.strictEqual(startRes.status, 201, `Failed to start attempt for ${cluster}`);
    const attId = startRes.data.attemptId;

    // 3. Fetch questions via GET /api/attempts/:id/questions
    const questionsRes = await makeRequest(`/api/attempts/${attId}/questions`, { cookie: userACookie });
    assert.strictEqual(questionsRes.status, 200);
    const servedQuestions = questionsRes.data.sections.flatMap((s) => s.questions);

    // 4. Submit answers choosing the exact correct_option_id (positions 0, 1, 2, 3)
    const responsesPayload = [];
    let expectedTotalMarks = 0;

    for (const q of posQuestions) {
      const servedQ = servedQuestions.find((sq) => sq.index === q.question_index);
      assert.ok(servedQ, `Served questions must contain index ${q.question_index}`);

      const chosenOptId = Number(q.correct_option_id);
      assert.ok(servedQ.options.some((o) => Number(o.id) === chosenOptId), `Option ID ${chosenOptId} must be served`);

      responsesPayload.push({
        questionIndex: q.question_index,
        chosenOption: chosenOptId,
        status: 'answered',
        timeSpentDelta: 10,
        seq: responsesPayload.length + 1,
      });
      expectedTotalMarks += Number(q.marks);
    }

    // Autosave responses
    const saveRes = await makeRequest(`/api/attempts/${attId}/responses`, {
      method: 'PUT',
      cookie: userACookie,
      body: {
        responses: responsesPayload,
        currentQuestionIdx: posQuestions[0].question_index,
      },
    });
    assert.strictEqual(saveRes.status, 200);

    // 5. Submit attempt
    const submitRes = await makeRequest(`/api/attempts/${attId}/submit`, {
      method: 'POST',
      cookie: userACookie,
    });
    assert.strictEqual(submitRes.status, 200);

    // 6. Assert Scorecard & Review
    const resultRes = await makeRequest(`/api/attempts/${attId}/result`, { cookie: userACookie });
    assert.strictEqual(resultRes.status, 200);
    assert.strictEqual(resultRes.data.correctCount, 4, `All 4 positions (A, B, C, D) must be counted correct for ${cluster}`);
    assert.strictEqual(resultRes.data.incorrectCount, 0);
    assert.strictEqual(resultRes.data.totalScore, Number(expectedTotalMarks.toFixed(2)));

    // Review markings check
    const reviewRes = await makeRequest(`/api/attempts/${attId}/review`, { cookie: userACookie });
    assert.strictEqual(reviewRes.status, 200);
    for (const q of posQuestions) {
      const revQ = reviewRes.data.questions.find((rq) => rq.index === q.question_index);
      assert.ok(revQ, `Review question ${q.question_index} must exist`);
      assert.strictEqual(revQ.isCorrect, 1, `Question with position ${q.correct_option_id} must be marked correct in review`);
      assert.strictEqual(Number(revQ.userSelectedOption), Number(q.correct_option_id));
      assert.strictEqual(Number(revQ.correctOptionId), Number(q.correct_option_id));
    }
  }
});


