const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');

const testUsersDbPath = path.join(__dirname, 'test_users_sectional.db');
if (fs.existsSync(testUsersDbPath)) {
  try { fs.unlinkSync(testUsersDbPath); } catch {}
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'sectional_admin';
process.env.ADMIN_PASSWORD = 'SectionalAdmin@123';

const { usersDb, getContentDb } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');
const { seedAdmin } = require('../src/db/seed');
const app = require('../src/index');

let server;
let baseUrl;
let studentCookie;
let sampleTestId;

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
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES (?, ?, ?, 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run('sectional_student', hash, 'Sectional Student');

  const contentDb = getContentDb();
  // Find a test with multiple sections
  const multiSec = contentDb.prepare(`
    SELECT test_id, COUNT(DISTINCT section_name) as sec_count
    FROM questions
    GROUP BY test_id
    HAVING sec_count >= 2
    LIMIT 1
  `).get();

  sampleTestId = multiSec ? multiSec.test_id : 'OLIVEBOARD_100_CGL_Tier-2_Mock14';

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  baseUrl = `http://localhost:${port}`;

  // Log in student
  const loginRes = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'sectional_student', password: 'StudentPassword@123' },
  });
  assert.strictEqual(loginRes.status, 200);
  studentCookie = loginRes.headers['set-cookie'][0].split(';')[0];
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (fs.existsSync(testUsersDbPath)) {
    try { fs.unlinkSync(testUsersDbPath); } catch {}
  }
});

test('1. Overall Timing Mode Test behaves normally', async () => {
  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: studentCookie,
    body: { testId: sampleTestId },
  });
  assert.strictEqual(startRes.status, 201);
  assert.strictEqual(startRes.data.timingMode, 'overall');
  assert.strictEqual(startRes.data.sectionSecondsRemaining, null);
  assert.ok(startRes.data.secondsRemaining > 0);

  const attId = startRes.data.attemptId;

  // Submit test
  const subRes = await makeRequest(`/api/attempts/${attId}/submit`, {
    method: 'POST',
    cookie: studentCookie,
  });
  assert.strictEqual(subRes.status, 200);
  assert.strictEqual(subRes.data.status, 'submitted');
});

test('2. Sectional Timing Setup, Locking & Auto-Advance', async () => {
  // Set test override to sectional with 2-second sections for fast testing
  const contentDb = getContentDb();
  const qList = contentDb.prepare(`
    SELECT question_index, section_name, correct_option_id, marks, negative_marks
    FROM questions WHERE test_id = ? ORDER BY question_index ASC
  `).all(sampleTestId);

  const distinctSecNames = Array.from(new Set(qList.map(q => q.section_name)));
  assert.ok(distinctSecNames.length >= 2, 'Must have at least 2 sections');

  const sec1Questions = qList.filter(q => q.section_name === distinctSecNames[0]);
  const sec2Questions = qList.filter(q => q.section_name === distinctSecNames[1]);

  const secDurations = {};
  secDurations[distinctSecNames[0]] = 3; // 3 seconds
  secDurations[distinctSecNames[1]] = 3; // 3 seconds

  usersDb.prepare(`
    INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
    VALUES (?, 'sectional', ?, datetime('now'))
  `).run(sampleTestId, JSON.stringify(secDurations));

  // Start sectional test
  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: studentCookie,
    body: { testId: sampleTestId },
  });
  assert.strictEqual(startRes.status, 201);
  assert.strictEqual(startRes.data.timingMode, 'sectional');
  assert.strictEqual(startRes.data.currentSectionIdx, 0);
  assert.ok(startRes.data.sectionSecondsRemaining > 0);
  const attId = startRes.data.attemptId;

  // Fetch questions
  const qRes = await makeRequest(`/api/attempts/${attId}/questions`, { cookie: studentCookie });
  assert.strictEqual(qRes.status, 200);
  assert.strictEqual(qRes.data.timingMode, 'sectional');
  assert.strictEqual(qRes.data.currentSectionIdx, 0);
  assert.strictEqual(qRes.data.sections[0].isLocked, false);
  assert.strictEqual(qRes.data.sections[1].isLocked, true);

  // Attempting to answer a question from Section 2 while Section 1 is active must return 403 Forbidden
  const sec2Q = sec2Questions[0];
  const writeLockedRes = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [
        { questionIndex: sec2Q.question_index, chosenOption: 1, status: 'answered', timeSpentDelta: 1, seq: 1 },
      ],
      currentQuestionIdx: sec2Q.question_index,
    },
  });
  assert.strictEqual(writeLockedRes.status, 403, 'Must reject answering locked section questions');

  // Answer Section 1 question successfully
  const sec1Q = sec1Questions[0];
  const writeSec1Res = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [
        { questionIndex: sec1Q.question_index, chosenOption: Number(sec1Q.correct_option_id), status: 'answered', timeSpentDelta: 1, seq: 1 },
      ],
      currentQuestionIdx: sec1Q.question_index,
    },
  });
  assert.strictEqual(writeSec1Res.status, 200);

  // Early Section Submit: moves forward to Section 2 immediately without carrying over unused time
  const secSubRes = await makeRequest(`/api/attempts/${attId}/section-submit`, {
    method: 'POST',
    cookie: studentCookie,
  });
  assert.strictEqual(secSubRes.status, 200);
  assert.strictEqual(secSubRes.data.currentSectionIdx, 1);
  assert.strictEqual(secSubRes.data.testFinished, false);

  // Section 1 is now completed/locked; Section 2 is open
  const qRes2 = await makeRequest(`/api/attempts/${attId}/questions`, { cookie: studentCookie });
  assert.strictEqual(qRes2.data.currentSectionIdx, 1);
  assert.strictEqual(qRes2.data.sections[0].isCompleted, true);
  assert.strictEqual(qRes2.data.sections[0].isLocked, true);
  assert.strictEqual(qRes2.data.sections[1].isLocked, false);

  // Answering Section 1 now that it is completed must be rejected (cannot go back)
  const writeOldSecRes = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [
        { questionIndex: sec1Q.question_index, chosenOption: 2, status: 'answered', timeSpentDelta: 1, seq: 2 },
      ],
      currentQuestionIdx: sec1Q.question_index,
    },
  });
  assert.strictEqual(writeOldSecRes.status, 403, 'Cannot modify answers to finished sections');

  // Answering Section 2 question is allowed
  const writeSec2 = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [
        { questionIndex: sec2Q.question_index, chosenOption: Number(sec2Q.correct_option_id), status: 'answered', timeSpentDelta: 1, seq: 1 },
      ],
      currentQuestionIdx: sec2Q.question_index,
    },
  });
  assert.strictEqual(writeSec2.status, 200);

  // Submitting remaining sections until the end finishes test
  let lastSecSubmit;
  while (true) {
    lastSecSubmit = await makeRequest(`/api/attempts/${attId}/section-submit`, {
      method: 'POST',
      cookie: studentCookie,
    });
    assert.strictEqual(lastSecSubmit.status, 200);
    if (lastSecSubmit.data.testFinished) break;
  }
  assert.strictEqual(lastSecSubmit.data.testFinished, true);
});

test('3. Expired-while-away auto-advances sections on server clock', async () => {
  // Set generous section durations: 60s per section
  const contentDb = getContentDb();
  const qList = contentDb.prepare(`
    SELECT DISTINCT section_name FROM questions WHERE test_id = ?
  `).all(sampleTestId);
  const secDurations = {};
  for (const s of qList) {
    secDurations[s.section_name] = 60;
  }
  usersDb.prepare(`
    INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
    VALUES (?, 'sectional', ?, datetime('now'))
  `).run(sampleTestId, JSON.stringify(secDurations));

  // Start sectional attempt
  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: studentCookie,
    body: { testId: sampleTestId },
  });
  assert.strictEqual(startRes.status, 201);
  const attId = startRes.data.attemptId;

  // Fast-forward section 0 deadline into the past by 5 seconds (using ISO string)
  const pastIso = new Date(Date.now() - 5000).toISOString();
  usersDb.prepare(`
    UPDATE attempts
    SET section_deadline = ?
    WHERE id = ?
  `).run(pastIso, attId);

  // Candidate resumes (calls questions)
  const resumeRes = await makeRequest(`/api/attempts/${attId}/questions`, { cookie: studentCookie });
  assert.strictEqual(resumeRes.status, 200);
  assert.strictEqual(resumeRes.data.currentSectionIdx, 1, 'Must have advanced to section 1');
  assert.strictEqual(resumeRes.data.sections[0].isCompleted, true);
  assert.strictEqual(resumeRes.data.sections[1].isLocked, false);

  // Clean up
  while (true) {
    const res = await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: studentCookie });
    if (res.data.testFinished) break;
  }
});

test('4. Auto-advance when section timer reaches 0 on client poll/sync', async () => {
  // Set test override with short section: 1s for section 1
  const contentDb = getContentDb();
  const qList = contentDb.prepare(`
    SELECT DISTINCT section_name FROM questions WHERE test_id = ?
  `).all(sampleTestId);
  const secDurations = {};
  for (const s of qList) {
    secDurations[s.section_name] = 1; // 1 second per section
  }
  usersDb.prepare(`
    INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
    VALUES (?, 'sectional', ?, datetime('now'))
  `).run(sampleTestId, JSON.stringify(secDurations));

  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: studentCookie,
    body: { testId: sampleTestId },
  });
  assert.strictEqual(startRes.status, 201);
  const attId = startRes.data.attemptId;

  // Wait 1.5 seconds for section 0 timer to naturally elapse
  await new Promise((resolve) => setTimeout(resolve, 1500));

  // Poll /questions
  const pollRes = await makeRequest(`/api/attempts/${attId}/questions`, { cookie: studentCookie });
  assert.strictEqual(pollRes.status, 200);
  assert.strictEqual(pollRes.data.currentSectionIdx, 1, 'Auto-advanced to section 1 after 1 second');
  assert.strictEqual(pollRes.data.sections[0].isCompleted, true);
  assert.strictEqual(pollRes.data.sections[1].isLocked, false);

  // Clean up by submitting remaining
  while (true) {
    const res = await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: studentCookie });
    if (res.data.testFinished) break;
  }
});

test('5. Sectional Scoring and Result Scorecard correctness', async () => {
  const contentDb = getContentDb();
  const qList = contentDb.prepare(`
    SELECT question_index, section_name, correct_option_id, marks, negative_marks, is_qualifying
    FROM questions WHERE test_id = ? ORDER BY question_index ASC
  `).all(sampleTestId);

  const distinctSecNames = Array.from(new Set(qList.map(q => q.section_name)));
  const sec1 = qList.filter(q => q.section_name === distinctSecNames[0]);
  const sec2 = qList.filter(q => q.section_name === distinctSecNames[1]);

  const secDurations = {};
  for (const s of distinctSecNames) {
    secDurations[s] = 120;
  }
  usersDb.prepare(`
    INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
    VALUES (?, 'sectional', ?, datetime('now'))
  `).run(sampleTestId, JSON.stringify(secDurations));

  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: studentCookie,
    body: { testId: sampleTestId },
  });
  const attId = startRes.data.attemptId;

  // In section 1: Answer 1 correct (+2) and 1 wrong (-0.5)
  const q1 = sec1[0];
  const q2 = sec1[1];
  const q1Correct = Number(q1.correct_option_id);
  const q2Wrong = q1Correct === 1 ? 2 : 1;

  await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [
        { questionIndex: q1.question_index, chosenOption: q1Correct, status: 'answered', timeSpentDelta: 5, seq: 1 },
        { questionIndex: q2.question_index, chosenOption: q2Wrong, status: 'answered', timeSpentDelta: 5, seq: 2 },
      ],
      currentQuestionIdx: q1.question_index,
    },
  });

  // Submit all sections to finish test
  while (true) {
    const res = await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: studentCookie });
    if (res.data.testFinished) break;
  }

  // Check scorecard result
  const resRes = await makeRequest(`/api/attempts/${attId}/result`, { cookie: studentCookie });
  assert.strictEqual(resRes.status, 200);
  assert.strictEqual(resRes.data.correctCount, 1);
  assert.strictEqual(resRes.data.incorrectCount, 1);
  const expectedScore = q1.marks - Math.abs(q2.negative_marks);
  assert.strictEqual(resRes.data.totalScore, expectedScore);
  assert.strictEqual(resRes.data.negativeMarksLost, Math.abs(q2.negative_marks));
  assert.ok(resRes.data.sections.length >= 2);
});
