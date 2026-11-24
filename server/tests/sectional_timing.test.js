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
let student2Cookie;
let overallTestId; // Real non-CGL multi-section test with timing_mode = 'overall'
let cglTestId;     // Real SSC CGL full mock (4 x 25q, default proportional 900s each in content.db)
let cglTier2Id;    // Real SSC CGL Tier-2 full mock (5 modules with override_table in content.db)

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
        resolve({ status: res.statusCode, headers: res.headers, data: parsed });
      });
    });

    req.on('error', reject);
    if (bodyData) req.write(bodyData);
    req.end();
  });
}

test.before(async () => {
  await seedAdmin();
  const hash1 = await hashPassword('StudentPassword@123');
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES ('sectional_student', ?, 'Sectional Student', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(hash1);

  const hash2 = await hashPassword('StudentPassword@123');
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, failed_login_count, created_at, updated_at)
    VALUES ('sectional_student2', ?, 'Sectional Student 2', 'member', 0, 1, 0, datetime('now'), datetime('now'))
  `).run(hash2);

  const contentDb = getContentDb();
  const nonCgl = contentDb.prepare(`
    SELECT t.id, COUNT(s.section_index) AS n
    FROM tests t JOIN test_sections s ON s.test_id = t.id AND s.test_version = t.version
    WHERE t.is_current = 1 AND t.is_hidden = 0 AND t.category != 'SSC CGL' AND t.timing_mode = 'overall'
    GROUP BY t.id HAVING n >= 2 LIMIT 1
  `).get();
  overallTestId = nonCgl.id;

  const cgl = contentDb.prepare(`
    SELECT t.id
    FROM tests t
    WHERE t.is_current = 1 AND t.is_hidden = 0 AND t.category = 'SSC CGL' AND t.test_type = 'full'
      AND t.tier != 'Tier-2' AND t.timing_mode = 'sectional' AND t.playable_questions = 100
    ORDER BY t.display_number ASC LIMIT 1
  `).get();
  cglTestId = cgl.id;

  const tier2 = contentDb.prepare(`
    SELECT t.id
    FROM tests t
    WHERE t.is_current = 1 AND t.is_hidden = 0 AND t.category = 'SSC CGL' AND t.test_type = 'full'
      AND t.tier = 'Tier-2' AND t.timing_mode = 'sectional'
    ORDER BY t.display_number ASC LIMIT 1
  `).get();
  cglTier2Id = tier2.id;

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://localhost:${server.address().port}`;

  const loginRes1 = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'sectional_student', password: 'StudentPassword@123' },
  });
  assert.strictEqual(loginRes1.status, 200);
  studentCookie = loginRes1.headers['set-cookie'][0].split(';')[0];

  const loginRes2 = await makeRequest('/api/auth/login', {
    method: 'POST',
    body: { username: 'sectional_student2', password: 'StudentPassword@123' },
  });
  assert.strictEqual(loginRes2.status, 200);
  student2Cookie = loginRes2.headers['set-cookie'][0].split(';')[0];
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  try { usersDb.close(); } catch {}
  if (fs.existsSync(testUsersDbPath)) {
    try { fs.unlinkSync(testUsersDbPath); } catch {}
  }
});

test('1. Non-CGL "overall" multi-section test behaves identically as before (free section switching)', async () => {
  const secRes = await makeRequest(`/api/tests/${overallTestId}/sections`, { cookie: studentCookie });
  assert.strictEqual(secRes.status, 200);
  assert.strictEqual(secRes.data.timingMode, 'overall');
  assert.ok(secRes.data.sections.length >= 2);

  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: studentCookie,
    body: { testId: overallTestId },
  });
  assert.strictEqual(startRes.status, 201);
  assert.strictEqual(startRes.data.timingMode, 'overall');
  assert.strictEqual(startRes.data.sectionSecondsRemaining, null);
  assert.ok(startRes.data.secondsRemaining > 0);
  const attId = startRes.data.attemptId;

  const qRes = await makeRequest(`/api/attempts/${attId}/questions`, { cookie: studentCookie });
  assert.strictEqual(qRes.status, 200);
  assert.strictEqual(qRes.data.timingMode, 'overall');
  assert.ok(qRes.data.sections.every((s) => !s.isLocked && !s.isCompleted && s.questions.length > 0), 'All sections unlocked with full questions in overall mode');

  // Can answer Section 3 then go back to Section 1 freely
  const qLastSec = qRes.data.sections[qRes.data.sections.length - 1].questions[0];
  const qFirstSec = qRes.data.sections[0].questions[0];
  const w1 = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [
        { questionIndex: qLastSec.index, chosenOption: 0, status: 'answered', timeSpentDelta: 2, seq: 1 },
        { questionIndex: qFirstSec.index, chosenOption: 1, status: 'answered', timeSpentDelta: 2, seq: 2 },
      ],
    },
  });
  assert.strictEqual(w1.status, 200);

  // section-submit is rejected on overall tests
  const secSub = await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: studentCookie });
  assert.strictEqual(secSub.status, 400);

  const subRes = await makeRequest(`/api/attempts/${attId}/submit`, { method: 'POST', cookie: studentCookie });
  assert.strictEqual(subRes.status, 200);
  assert.strictEqual(subRes.data.status, 'submitted');
});

test('2. Real CGL full mocks use content.db sectional defaults (no test_overrides needed) and Tier-2 override layout', async () => {
  // Verify Tier-2 layout from override_table in content.db
  const t2Sec = await makeRequest(`/api/tests/${cglTier2Id}/sections`, { cookie: studentCookie });
  assert.strictEqual(t2Sec.status, 200);
  assert.strictEqual(t2Sec.data.timingMode, 'sectional');
  assert.deepStrictEqual(
    t2Sec.data.sections.map((s) => s.durationSeconds),
    [1800, 1800, 2340, 1260, 900],
    'Tier-2 defaults in content.db must equal [30m, 30m, 39m, 21m, 15m]'
  );

  // Verify library listing returns timingMode='sectional' on CGL full mocks
  const libRes = await makeRequest('/api/tests?category=SSC%20CGL&test_type=full&sort=number&limit=10', { cookie: studentCookie });
  assert.strictEqual(libRes.status, 200);
  const foundCgl = libRes.data.tests.find((t) => t.id === cglTestId);
  assert.ok(foundCgl, 'CGL full mock should appear in page 1');
  assert.strictEqual(foundCgl.timingMode, 'sectional');

  // Verify 4x25q proportional 60-minute test gets 900s each out of the box
  const secMeta = await makeRequest(`/api/tests/${cglTestId}/sections`, { cookie: studentCookie });
  assert.strictEqual(secMeta.status, 200);
  assert.strictEqual(secMeta.data.timingMode, 'sectional');
  assert.deepStrictEqual(secMeta.data.sections.map((s) => s.durationSeconds), [900, 900, 900, 900]);
});

test('3. Real CGL full mock: locked section read/write rejected, early Submit Section, no going back, refresh & clock immunity', async () => {
  const contentDb = getContentDb();
  const qList = contentDb.prepare(`
    SELECT question_index, section_name, correct_option_id, marks, negative_marks
    FROM questions WHERE test_id = ? AND media_missing = 0 AND unplayable_reason IS NULL
    ORDER BY question_index ASC
  `).all(cglTestId);
  const secNames = Array.from(new Set(qList.map((q) => q.section_name)));
  const sec0Qs = qList.filter((q) => q.section_name === secNames[0]);
  const sec1Qs = qList.filter((q) => q.section_name === secNames[1]);

  // Start WITHOUT any test_overrides entry in users.db
  const startRes = await makeRequest('/api/attempts', {
    method: 'POST',
    cookie: studentCookie,
    body: { testId: cglTestId },
  });
  assert.strictEqual(startRes.status, 201);
  assert.strictEqual(startRes.data.timingMode, 'sectional');
  assert.strictEqual(startRes.data.currentSectionIdx, 0);
  assert.ok(startRes.data.sectionSecondsRemaining >= 898 && startRes.data.sectionSecondsRemaining <= 900);
  assert.strictEqual(startRes.data.totalSecondsRemaining, startRes.data.sectionSecondsRemaining + 2700, 'Total remaining must equal sum of remaining section times');
  const attId = startRes.data.attemptId;

  // Read /questions: only Section 0 has questions; Sections 1..3 are locked with empty questions array
  const qRes = await makeRequest(`/api/attempts/${attId}/questions`, { cookie: studentCookie });
  assert.strictEqual(qRes.status, 200);
  assert.strictEqual(qRes.data.sections[0].questions.length, 25);
  assert.strictEqual(qRes.data.sections[0].isLocked, false);
  for (let i = 1; i < 4; i++) {
    assert.strictEqual(qRes.data.sections[i].isLocked, true);
    assert.strictEqual(qRes.data.sections[i].questions.length, 0, 'Server must strip questions from locked sections');
    assert.strictEqual(qRes.data.sections[i].questionCount, 25);
  }

  // Explicit request to read locked Section 1 is rejected with 403
  const readLocked = await makeRequest(`/api/attempts/${attId}/questions?sectionIdx=1`, { cookie: studentCookie });
  assert.strictEqual(readLocked.status, 403, 'Reading locked section must be rejected');

  // Writing to locked Section 1 is rejected with 403 and leaves DB untouched
  const writeLocked = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [{ questionIndex: sec1Qs[0].question_index, chosenOption: 0, status: 'answered', timeSpentDelta: 3, seq: 1 }],
      currentQuestionIdx: sec1Qs[0].question_index,
    },
  });
  assert.strictEqual(writeLocked.status, 403);
  const dbRowLocked = usersDb.prepare('SELECT chosen_option FROM attempt_responses WHERE attempt_id = ? AND question_index = ?').get(attId, sec1Qs[0].question_index);
  assert.strictEqual(dbRowLocked.chosen_option, null);

  // Answer Q1 of Section 0 + send spoofed device clock fields (must be ignored)
  const wSec0 = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    headers: { 'X-Client-Time': new Date(Date.now() - 3600000).toISOString() },
    body: {
      clientTimestamp: Date.now() - 3600000,
      responses: [{ questionIndex: sec0Qs[0].question_index, chosenOption: Number(sec0Qs[0].correct_option_id), status: 'answered', timeSpentDelta: 4, seq: 1 }],
      currentQuestionIdx: sec0Qs[0].question_index,
    },
  });
  assert.strictEqual(wSec0.status, 200);
  assert.ok(wSec0.data.sectionSecondsRemaining <= 900 && wSec0.data.sectionSecondsRemaining >= 895, 'Server timer ignores device clock');

  // Early Submit Section -> Section 1 starts at full 900s (unused time from Section 0 is NOT carried over)
  const earlySub = await makeRequest(`/api/attempts/${attId}/section-submit`, {
    method: 'POST',
    cookie: studentCookie,
    body: { sectionIdx: 0 },
  });
  assert.strictEqual(earlySub.status, 200);
  assert.strictEqual(earlySub.data.currentSectionIdx, 1);
  assert.strictEqual(earlySub.data.sectionSecondsRemaining, 900, 'Unused time must NOT carry over');
  assert.strictEqual(earlySub.data.totalSecondsRemaining, 2700, 'Total = 900 + 900 + 900');

  // Refresh/Resume preserves Section 1, remaining time, and saved Q1 response
  const activeRes = await makeRequest('/api/attempts/active', { cookie: studentCookie });
  assert.strictEqual(activeRes.data.activeAttempt.currentSectionIdx, 1);
  const attState = await makeRequest(`/api/attempts/${attId}`, { cookie: studentCookie });
  assert.strictEqual(attState.data.attempt.currentSectionIdx, 1);
  assert.strictEqual(attState.data.attempt.responses[sec0Qs[0].question_index].chosenOption, Number(sec0Qs[0].correct_option_id));

  // Going back to finished Section 0 is rejected for BOTH read and write
  const readFinished = await makeRequest(`/api/attempts/${attId}/questions?sectionIdx=0`, { cookie: studentCookie });
  assert.strictEqual(readFinished.status, 403, 'Reading finished Section 0 must be rejected');
  const writeFinished = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [{ questionIndex: sec0Qs[0].question_index, chosenOption: (Number(sec0Qs[0].correct_option_id) + 1) % 4, status: 'answered', timeSpentDelta: 1, seq: 2 }],
    },
  });
  assert.strictEqual(writeFinished.status, 403, 'Modifying finished Section 0 must be rejected immediately');

  // Finish remaining sections to clean up
  while (true) {
    const r = await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: studentCookie });
    if (r.data.testFinished) break;
  }
});

test('4. Admin override in users.db wins over content.db, grace window saves final answer on expiry, and expired past-grace write rejected', async () => {
  const contentDb = getContentDb();
  const qList = contentDb.prepare(`
    SELECT question_index, section_name, correct_option_id
    FROM questions WHERE test_id = ? AND media_missing = 0 AND unplayable_reason IS NULL
    ORDER BY question_index ASC
  `).all(cglTestId);
  const secNames = Array.from(new Set(qList.map((q) => q.section_name)));
  const sec0Qs = qList.filter((q) => q.section_name === secNames[0]);

  const ovMap = { [secNames[0]]: 2, [secNames[1]]: 60, [secNames[2]]: 60, [secNames[3]]: 60 };
  usersDb.prepare(`
    INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
    VALUES (?, 'sectional', ?, datetime('now'))
  `).run(cglTestId, JSON.stringify(ovMap));

  const startRes = await makeRequest('/api/attempts', { method: 'POST', cookie: studentCookie, body: { testId: cglTestId } });
  assert.strictEqual(startRes.status, 201);
  const attId = startRes.data.attemptId;
  assert.ok(startRes.data.sectionSecondsRemaining <= 2, 'users.db override (2s) must win over content.db default (900s)');
  assert.strictEqual(startRes.data.totalSecondsRemaining, startRes.data.sectionSecondsRemaining + 180);

  // Save Q1 before expiry
  const preSave = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: { responses: [{ questionIndex: sec0Qs[0].question_index, chosenOption: Number(sec0Qs[0].correct_option_id), status: 'answered', timeSpentDelta: 1, seq: 1 }] },
  });
  assert.strictEqual(preSave.status, 200);

  // Wait 2.3s so Section 0 expires on server clock (within 5s grace window)
  await new Promise((r) => setTimeout(r, 2300));

  // Final flush for Q2 in Section 0 arrives within 5s grace -> accepted AND advances to Section 1
  const graceSave = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: { responses: [{ questionIndex: sec0Qs[1].question_index, chosenOption: Number(sec0Qs[1].correct_option_id), status: 'answered', timeSpentDelta: 2, seq: 2 }] },
  });
  assert.strictEqual(graceSave.status, 200);
  assert.strictEqual(graceSave.data.currentSectionIdx, 1, 'Response must advance attempt to Section 1 after accepting grace save');

  const q2Saved = usersDb.prepare('SELECT chosen_option FROM attempt_responses WHERE attempt_id = ? AND question_index = ?').get(attId, sec0Qs[1].question_index);
  assert.strictEqual(q2Saved.chosen_option, Number(sec0Qs[1].correct_option_id), 'Grace-window answer must be persisted');

  // Once past the 5s grace window, writes to Section 0 are rejected with 403
  usersDb.prepare('UPDATE attempts SET prev_section_closed_at = ? WHERE id = ?').run(new Date(Date.now() - 10000).toISOString(), attId);
  const postGraceSave = await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: { responses: [{ questionIndex: sec0Qs[2].question_index, chosenOption: 0, status: 'answered', timeSpentDelta: 1, seq: 3 }] },
  });
  assert.strictEqual(postGraceSave.status, 403, 'Write to Section 0 after grace window must be rejected');

  while (true) {
    const r = await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: studentCookie });
    if (r.data.testFinished) break;
  }
});

test('5. Offline for TWO elapsed sections lands cleanly in Section 3 with exact remaining time', async () => {
  const contentDb = getContentDb();
  const qList = contentDb.prepare(`
    SELECT DISTINCT section_name FROM questions WHERE test_id = ? ORDER BY question_index ASC
  `).all(cglTestId);
  const ovMap = { [qList[0].section_name]: 30, [qList[1].section_name]: 30, [qList[2].section_name]: 60, [qList[3].section_name]: 60 };
  usersDb.prepare(`
    INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
    VALUES (?, 'sectional', ?, datetime('now'))
  `).run(cglTestId, JSON.stringify(ovMap));

  const startRes = await makeRequest('/api/attempts', { method: 'POST', cookie: student2Cookie, body: { testId: cglTestId } });
  assert.strictEqual(startRes.status, 201);
  const attId = startRes.data.attemptId;

  // Backdate section_started_at and section_deadline by 65 seconds (30s of Sec 0 + 30s of Sec 1 + 5s into Sec 2)
  const startedMs = Date.now() - 65000;
  usersDb.prepare(`
    UPDATE attempts SET started_at = ?, section_started_at = ?, section_deadline = ?, deadline = ? WHERE id = ?
  `).run(
    new Date(startedMs).toISOString(),
    new Date(startedMs).toISOString(),
    new Date(startedMs + 30000).toISOString(),
    new Date(startedMs + 180000).toISOString(),
    attId
  );

  const qRes = await makeRequest(`/api/attempts/${attId}/questions`, { cookie: student2Cookie });
  assert.strictEqual(qRes.status, 200);
  assert.strictEqual(qRes.data.currentSectionIdx, 2, 'Two elapsed sections (30+30=60s) must land user in Section idx 2 (Section 3)');
  assert.ok(qRes.data.sections[0].isCompleted && qRes.data.sections[1].isCompleted);
  assert.strictEqual(qRes.data.sections[0].questions.length, 0);
  assert.strictEqual(qRes.data.sections[1].questions.length, 0);
  assert.strictEqual(qRes.data.sections[2].isLocked, false);
  assert.strictEqual(qRes.data.sections[2].questions.length, 25);
  assert.ok(qRes.data.sectionSecondsRemaining >= 52 && qRes.data.sectionSecondsRemaining <= 56, `Expected ~55s left in Sec 3, got ${qRes.data.sectionSecondsRemaining}`);
  assert.strictEqual(qRes.data.totalSecondsRemaining, qRes.data.sectionSecondsRemaining + 60);

  while (true) {
    const r = await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: student2Cookie });
    if (r.data.testFinished) break;
  }
});

test('6. Last section expiry auto-submits attempt and scores per section accurately', async () => {
  const contentDb = getContentDb();
  const qList = contentDb.prepare(`
    SELECT question_index, section_name, correct_option_id, marks, negative_marks
    FROM questions WHERE test_id = ? AND media_missing = 0 AND unplayable_reason IS NULL
    ORDER BY question_index ASC
  `).all(cglTestId);
  const secNames = Array.from(new Set(qList.map((q) => q.section_name)));
  const sec0 = qList.filter((q) => q.section_name === secNames[0]);
  const sec1 = qList.filter((q) => q.section_name === secNames[1]);
  const sec3 = qList.filter((q) => q.section_name === secNames[3]);

  const ovMap = { [secNames[0]]: 60, [secNames[1]]: 60, [secNames[2]]: 60, [secNames[3]]: 2 };
  usersDb.prepare(`
    INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
    VALUES (?, 'sectional', ?, datetime('now'))
  `).run(cglTestId, JSON.stringify(ovMap));

  const startRes = await makeRequest('/api/attempts', { method: 'POST', cookie: studentCookie, body: { testId: cglTestId } });
  const attId = startRes.data.attemptId;

  // Section 0: 1 correct (+2), 1 wrong (-0.5) => +1.5
  await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [
        { questionIndex: sec0[0].question_index, chosenOption: Number(sec0[0].correct_option_id), status: 'answered', timeSpentDelta: 4, seq: 1 },
        { questionIndex: sec0[1].question_index, chosenOption: (Number(sec0[1].correct_option_id) + 1) % 4, status: 'answered', timeSpentDelta: 4, seq: 2 },
      ],
    },
  });
  await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: studentCookie });

  // Section 1: 2 correct (+4)
  await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [
        { questionIndex: sec1[0].question_index, chosenOption: Number(sec1[0].correct_option_id), status: 'answered', timeSpentDelta: 4, seq: 1 },
        { questionIndex: sec1[1].question_index, chosenOption: Number(sec1[1].correct_option_id), status: 'answered', timeSpentDelta: 4, seq: 2 },
      ],
    },
  });
  await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: studentCookie });

  // Section 2: all skipped (0) -> advance to last section (Section 3, duration = 2s)
  await makeRequest(`/api/attempts/${attId}/section-submit`, { method: 'POST', cookie: studentCookie });

  // Answer 1 correct (+2) in Section 3, then wait 2.3s for last section to expire
  await makeRequest(`/api/attempts/${attId}/responses`, {
    method: 'PUT',
    cookie: studentCookie,
    body: {
      responses: [
        { questionIndex: sec3[0].question_index, chosenOption: Number(sec3[0].correct_option_id), status: 'answered', timeSpentDelta: 1, seq: 1 },
      ],
    },
  });

  await new Promise((r) => setTimeout(r, 2300));

  const attAfter = await makeRequest(`/api/attempts/${attId}`, { cookie: studentCookie });
  assert.strictEqual(attAfter.data.attempt.status, 'auto_submitted', 'Last section expiry must auto-submit test');

  const resRes = await makeRequest(`/api/attempts/${attId}/result`, { cookie: studentCookie });
  assert.strictEqual(resRes.status, 200);
  const expectedTotal = Number((Number(sec0[0].marks) - Math.abs(Number(sec0[1].negative_marks)) + Number(sec1[0].marks) + Number(sec1[1].marks) + Number(sec3[0].marks)).toFixed(2));
  assert.strictEqual(resRes.data.totalScore, expectedTotal);
  assert.strictEqual(resRes.data.correctCount, 4);
  assert.strictEqual(resRes.data.incorrectCount, 1);
  assert.strictEqual(resRes.data.negativeMarksLost, Math.abs(Number(sec0[1].negative_marks)));
  assert.strictEqual(resRes.data.sections.length, 4);
  const s0Res = resRes.data.sections.find((s) => s.name === secNames[0]);
  const s1Res = resRes.data.sections.find((s) => s.name === secNames[1]);
  const s3Res = resRes.data.sections.find((s) => s.name === secNames[3]);
  assert.strictEqual(s0Res.correct, 1);
  assert.strictEqual(s0Res.incorrect, 1);
  assert.strictEqual(s1Res.correct, 2);
  assert.strictEqual(s3Res.correct, 1);
});
