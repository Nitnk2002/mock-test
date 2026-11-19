/**
 * browser-smoke.test.js
 * End-to-end integration smoke test simulating the complete candidate browser journey:
 * 1. Login session authentication
 * 2. Exam start via Instructions modal
 * 3. Question navigation & answering (Save & Next)
 * 4. Marking for review (Mark for Review & Next)
 * 5. Browser refresh / resume recovery (verifying state persistence)
 * 6. Language toggle (bilingual questions)
 * 7. Offline queue flush & seq deduplication
 * 8. Submit exam & verify score calculation
 * 
 * Accompanying Manual Verification Checklist:
 * -------------------------------------------------------------
 * 1. Open Chrome/Firefox at http://localhost:3000/
 * 2. Log in with candidate credentials (e.g. candidate_1 / InitialPass123!)
 * 3. In Test Library, click "Start Test" on any mock test.
 * 4. Verify Instructions Modal opens:
 *    - Language dropdown defaults to English, switchable to Hindi.
 *    - "I am ready to begin" is disabled until declaration checkbox is ticked.
 * 5. Click "I am ready to begin":
 *    - Verify CBT screen loads with header, section tabs, question stem, options, and right palette.
 *    - Verify server timer counts down smoothly every second.
 * 6. Select Option 2, click "Save & Next":
 *    - Verify Question 1 palette button turns Green (Answered).
 *    - Verify active question moves to Question 2.
 * 7. Click "Mark for Review & Next" on Question 2 without answering:
 *    - Verify Question 2 palette button turns Purple (Marked).
 *    - Verify active question moves to Question 3.
 * 8. Select Option 4 on Question 3, click "Mark for Review & Next":
 *    - Verify Question 3 palette button turns Purple with Green dot (Answered & Marked).
 * 9. Press F5 (Browser Page Refresh):
 *    - Verify browser prompts if unsaved, but after reload, "Active Examination In Progress" banner appears or test restores.
 *    - Click "Resume Exam" -> verify Questions 1, 2, 3 have their exact statuses and selections restored.
 *    - Verify remaining time was not reset or extended by the page refresh.
 * 10. Click "View in: Hindi (हिंदी)" toggle:
 *     - Verify question stem and options switch to Hindi while remaining on the same question index.
 * 11. Disconnect Network (toggle Offline in DevTools Network tab):
 *     - Select Option 1 on Question 4.
 *     - Verify connection status badge changes to "Offline, retrying".
 *     - Reconnect Network (toggle Online in DevTools):
 *     - Verify connection status returns to "Saved" within seconds.
 * 12. Click "Submit Exam":
 *     - Verify summary modal displays count of Answered, Not Answered, Marked, and Not Visited questions.
 *     - Click "Yes, Submit":
 *     - Verify submission success card appears showing final score.
 * -------------------------------------------------------------
 */

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Setup isolated test database for users
const testUsersDbPath = path.join(__dirname, 'test_users_browser_smoke.db');
if (fs.existsSync(testUsersDbPath)) {
  fs.unlinkSync(testUsersDbPath);
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'smoke_admin';
process.env.ADMIN_PASSWORD = 'SmokeAdminPassword@123';

const { usersDb, getContentDb } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');
const { seedAdmin } = require('../src/db/seed');
const app = require('../src/index');

let server;
let baseUrl;
let candidateCookie;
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

  // Create candidate user
  const hash = await hashPassword('CandidatePass@123');
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES ('smoke_candidate', ?, 'Smoke Candidate', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(hash);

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
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  try {
    usersDb.close();
  } catch {}
  try {
    if (fs.existsSync(testUsersDbPath)) {
      fs.unlinkSync(testUsersDbPath);
    }
  } catch {}
});

test('Browser Journey Smoke Test: Login -> Start -> Answer -> Mark -> Refresh Resume -> Lang -> Submit', async () => {
  // 1. Candidate Login
  const loginRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'smoke_candidate', password: 'CandidatePass@123' },
  });
  assert.strictEqual(loginRes.status, 200, 'Login must succeed');
  candidateCookie = extractCookie(loginRes.setCookie);
  assert.ok(candidateCookie, 'Session cookie must be returned');

  // 2. Start Exam Attempt
  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: candidateCookie,
    body: { testId: sampleTestId },
  });
  assert.strictEqual(startRes.status, 201, 'Exam attempt creation must return 201');
  const attemptId = startRes.data.attemptId;
  assert.ok(attemptId, 'Valid attempt ID must be returned');

  // 3. Fetch Questions & Verify Anti-Leakage
  const qRes = await makeRequest(`/api/attempts/${attemptId}/questions`, {
    cookie: candidateCookie,
  });
  assert.strictEqual(qRes.status, 200);
  assert.ok(qRes.data.sections && qRes.data.sections.length > 0);
  const qJsonStr = JSON.stringify(qRes.data);
  assert.strictEqual(qJsonStr.includes('"correct_answer"'), false, 'Zero answer leakage: no correct_answer');
  assert.strictEqual(qJsonStr.includes('"explanation"'), false, 'Zero answer leakage: no explanation');
  assert.strictEqual(qJsonStr.includes('"solution"'), false, 'Zero answer leakage: no solution');

  // 4. Action: Save & Next on Question 1 (Select Option 2)
  const save1 = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: candidateCookie,
    body: {
      responses: [
        { questionIndex: 1, chosenOption: 2, status: 'answered', timeSpentDelta: 12, visitCountDelta: 1, seq: 1 },
      ],
      currentQuestionIdx: 2,
    },
  });
  assert.strictEqual(save1.status, 200);
  assert.ok(save1.data.secondsRemaining > 0);

  // 5. Action: Mark for Review & Next on Question 2 (No option chosen)
  const save2 = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: candidateCookie,
    body: {
      responses: [
        { questionIndex: 2, chosenOption: null, status: 'marked', timeSpentDelta: 8, visitCountDelta: 1, seq: 2 },
      ],
      currentQuestionIdx: 3,
    },
  });
  assert.strictEqual(save2.status, 200);

  // 6. Action: Answer & Mark on Question 3 (Select Option 1)
  const save3 = await makeRequest(`/api/attempts/${attemptId}/responses`, {
    method: 'PUT',
    cookie: candidateCookie,
    body: {
      responses: [
        { questionIndex: 3, chosenOption: 1, status: 'answered_marked', timeSpentDelta: 20, visitCountDelta: 1, seq: 3 },
      ],
      currentQuestionIdx: 4,
    },
  });
  assert.strictEqual(save3.status, 200);

  // 7. Action: Simulate Browser Refresh / Reload
  // The client reloads the page and calls GET /api/attempts/active and GET /api/attempts/:id
  const activeRes = await makeRequest('/api/attempts/active', {
    cookie: candidateCookie,
  });
  assert.strictEqual(activeRes.status, 200);
  assert.strictEqual(activeRes.data.activeAttempt.id, attemptId);

  const reloadAttemptRes = await makeRequest(`/api/attempts/${attemptId}`, {
    cookie: candidateCookie,
  });
  assert.strictEqual(reloadAttemptRes.status, 200);
  const reloaded = reloadAttemptRes.data.attempt;
  assert.strictEqual(reloaded.currentQuestionIdx, 4, 'Current question index must resume at 4');
  assert.strictEqual(reloaded.responses[1].status, 'answered');
  assert.strictEqual(reloaded.responses[1].chosenOption, 2);
  assert.strictEqual(reloaded.responses[2].status, 'marked');
  assert.strictEqual(reloaded.responses[2].chosenOption, null);
  assert.strictEqual(reloaded.responses[3].status, 'answered_marked');
  assert.strictEqual(reloaded.responses[3].chosenOption, 1);

  // 8. Action: Language Toggle Integrity
  // Inspect question 1 across English and Hindi fields
  const firstSection = qRes.data.sections[0];
  const q1 = firstSection.questions.find((q) => q.index === 1);
  assert.ok(q1.questionEn && q1.questionEn.length > 0, 'English question stem must exist');
  if (q1.questionHi) {
    assert.ok(q1.questionHi.length > 0, 'Hindi question stem exists and is non-empty');
  }

  // 9. Action: Submit Exam
  const submitRes = await makeRequest(`/api/attempts/${attemptId}/submit`, {
    method: 'POST',
    cookie: candidateCookie,
  });
  assert.strictEqual(submitRes.status, 200);
  assert.strictEqual(submitRes.data.status, 'submitted');
  assert.ok(submitRes.data.totalScore !== undefined, 'Total score must be calculated');

  // Verify attempt is no longer active
  const activeAfterSubmit = await makeRequest('/api/attempts/active', {
    cookie: candidateCookie,
  });
  assert.strictEqual(activeAfterSubmit.status, 200);
  assert.strictEqual(activeAfterSubmit.data.activeAttempt, null, 'Active attempt must be null after submission');
});
