const express = require('express');
const { getContentDb, usersDb } = require('../db/connection');
const { requireAuth } = require('../middleware/auth');
const { scoreAttempt } = require('../services/scoring');

const router = express.Router();

// All exam routes require authentication
router.use(requireAuth);

/**
 * Helper to compute server-authoritative seconds remaining
 */
function computeSecondsRemaining(deadline) {
  if (!deadline) return null; // Untimed
  const diffMs = new Date(deadline).getTime() - Date.now();
  return Math.max(0, Math.floor(diffMs / 1000));
}

/**
 * Lazy check to auto-finalize an attempt if its deadline has expired
 */
function autoFinalizeIfExpired(attempt) {
  if (attempt.status !== 'in_progress') return attempt;
  if (!attempt.deadline) return attempt;

  const now = Date.now();
  const deadlineMs = new Date(attempt.deadline).getTime();
  if (deadlineMs <= now) {
    return scoreAttempt(attempt.id, 'auto_submitted');
  }
  return attempt;
}

/**
 * GET /api/attempts/active
 * Returns user's currently active in-progress attempt if any
 */
router.get('/active', (req, res) => {
  const contentDb = getContentDb();
  let attempt = usersDb.prepare(`
    SELECT * FROM attempts
    WHERE user_id = ? AND status = 'in_progress'
  `).get(req.user.id);

  if (!attempt) {
    return res.json({ activeAttempt: null });
  }

  // Check if expired
  attempt = autoFinalizeIfExpired(attempt);
  if (attempt.status !== 'in_progress') {
    return res.json({ activeAttempt: null });
  }

  const test = contentDb ? contentDb.prepare('SELECT title FROM tests WHERE id = ?').get(attempt.test_id) : null;
  const secondsRemaining = computeSecondsRemaining(attempt.deadline);

  res.json({
    activeAttempt: {
      id: attempt.id,
      testId: attempt.test_id,
      testTitle: test ? test.title : attempt.test_id,
      secondsRemaining,
      currentQuestionIdx: attempt.current_question_idx,
      startedAt: attempt.started_at,
      deadline: attempt.deadline,
    },
  });
});

/**
 * POST /api/attempts
 * Start or resume a mock test attempt
 */
router.post('/', (req, res) => {
  const { testId } = req.body || {};
  if (!testId || typeof testId !== 'string') {
    return res.status(400).json({ error: 'testId is required' });
  }

  const contentDb = getContentDb();
  if (!contentDb) {
    return res.status(503).json({ error: 'Content database not available' });
  }

  // 1. Check existing in-progress attempt for this user
  let existing = usersDb.prepare(`
    SELECT * FROM attempts
    WHERE user_id = ? AND status = 'in_progress'
  `).get(req.user.id);

  if (existing) {
    existing = autoFinalizeIfExpired(existing);

    if (existing.status === 'in_progress') {
      if (existing.test_id === testId) {
        // Resume same test
        return res.json({
          resumed: true,
          attemptId: existing.id,
          secondsRemaining: computeSecondsRemaining(existing.deadline),
        });
      } else {
        // Conflicting active test
        const activeTest = contentDb.prepare('SELECT title FROM tests WHERE id = ?').get(existing.test_id);
        return res.status(409).json({
          error: `You already have an active test in progress: "${activeTest ? activeTest.title : existing.test_id}". Please submit or complete it first.`,
          activeAttemptId: existing.id,
        });
      }
    }
  }

  // 2. Fetch test metadata from content.db
  const test = contentDb.prepare(`
    SELECT id, version, title, total_questions, playable_questions, playable_marks,
           duration_seconds, duration_source, sections_source
    FROM tests
    WHERE id = ? AND is_current = 1
  `).get(testId);

  if (!test) {
    return res.status(404).json({ error: `Mock test '${testId}' not found` });
  }

  // Check admin overrides for duration
  const override = usersDb.prepare('SELECT duration_seconds FROM test_overrides WHERE test_id = ?').get(testId);
  const effectiveDuration = (override && override.duration_seconds) ? override.duration_seconds : test.duration_seconds;

  // 3. Fetch playable question indexes (strictly media_missing = 0)
  const playableQuestions = contentDb.prepare(`
    SELECT question_index
    FROM questions
    WHERE test_id = ? AND test_version = ? AND media_missing = 0
    ORDER BY question_index ASC
  `).all(test.id, test.version);

  const playableIndices = playableQuestions.map((q) => q.question_index);
  if (playableIndices.length === 0) {
    return res.status(400).json({ error: 'This test contains no playable questions' });
  }

  const now = new Date();
  const deadline = new Date(now.getTime() + effectiveDuration * 1000);

  // 4. Create new attempt in users.db
  const insertAttemptStmt = usersDb.prepare(`
    INSERT INTO attempts (
      user_id, test_id, test_version, mode, time_option, status,
      started_at, deadline, last_autosave_at, current_question_idx,
      max_possible_score, question_set_json, created_at
    ) VALUES (?, ?, ?, 'full', 'standard', 'in_progress', ?, ?, ?, 1, ?, ?, ?)
  `);

  const info = insertAttemptStmt.run(
    req.user.id,
    test.id,
    test.version,
    now.toISOString(),
    deadline.toISOString(),
    now.toISOString(),
    test.playable_marks,
    JSON.stringify(playableIndices),
    now.toISOString()
  );

  const attemptId = info.lastInsertRowid;

  // 5. Initialize attempt_responses for each playable question
  const insertRespStmt = usersDb.prepare(`
    INSERT INTO attempt_responses (
      attempt_id, question_index, chosen_option, is_correct,
      status, time_spent_seconds, visit_count, answer_changes
    ) VALUES (?, ?, NULL, NULL, 'not_visited', 0, 0, 0)
  `);

  const initResponses = usersDb.transaction(() => {
    for (const qIdx of playableIndices) {
      insertRespStmt.run(attemptId, qIdx);
    }
  });
  initResponses();

  res.status(201).json({
    resumed: false,
    attemptId,
    secondsRemaining: effectiveDuration,
    startedAt: now.toISOString(),
    deadline: deadline.toISOString(),
  });
});

/**
 * GET /api/attempts/:id
 * Retrieve attempt metadata, saved responses, and remaining time
 */
router.get('/:id', (req, res) => {
  const attemptId = Number(req.params.id);
  const contentDb = getContentDb();

  let attempt = usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }

  // Strict user authorization (admin cannot alter or view exam in-progress without ownership)
  if (attempt.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied to this attempt' });
  }

  // Check lazy expiry
  attempt = autoFinalizeIfExpired(attempt);

  const test = contentDb ? contentDb.prepare('SELECT title, sections_source FROM tests WHERE id = ?').get(attempt.test_id) : null;
  const secondsRemaining = computeSecondsRemaining(attempt.deadline);

  // Fetch responses
  const responsesList = usersDb.prepare(`
    SELECT question_index, chosen_option, status, time_spent_seconds, visit_count
    FROM attempt_responses
    WHERE attempt_id = ?
    ORDER BY question_index ASC
  `).all(attemptId);

  const responses = {};
  for (const r of responsesList) {
    responses[r.question_index] = {
      chosenOption: r.chosen_option,
      status: r.status,
      timeSpent: r.time_spent_seconds,
      visitCount: r.visit_count,
    };
  }

  res.json({
    attempt: {
      id: attempt.id,
      testId: attempt.test_id,
      testTitle: test ? test.title : attempt.test_id,
      sectionsSource: test ? test.sections_source : 'unknown',
      status: attempt.status,
      startedAt: attempt.started_at,
      deadline: attempt.deadline,
      secondsRemaining,
      currentQuestionIdx: attempt.current_question_idx,
      maxPossibleScore: attempt.max_possible_score,
      responses,
    },
  });
});

/**
 * GET /api/attempts/:id/questions
 * Returns question stems, options, and section definitions.
 * ZERO ANSWER LEAKAGE: NEVER returns correct_option_id, solution_html, or explanation.
 */
router.get('/:id/questions', (req, res) => {
  const attemptId = Number(req.params.id);
  const contentDb = getContentDb();
  if (!contentDb) {
    return res.status(503).json({ error: 'Content database not available' });
  }

  const attempt = usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }

  // Strict ownership check
  if (attempt.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied to this attempt' });
  }

  const test = contentDb.prepare(`
    SELECT id, title, sections_source, duration_seconds
    FROM tests
    WHERE id = ? AND is_current = 1
  `).get(attempt.test_id);

  const playableIndices = JSON.parse(attempt.question_set_json || '[]');
  const playableSet = new Set(playableIndices);

  // Query question details WITHOUT answer keys or solutions
  const rawQuestions = contentDb.prepare(`
    SELECT question_index, section_name, marks, negative_marks, is_qualifying,
           question_en, question_hi, options_json, subject, topic
    FROM questions
    WHERE test_id = ? AND test_version = ?
    ORDER BY question_index ASC
  `).all(attempt.test_id, attempt.test_version);

  // Group by sections
  const isUnknownSections = !test || test.sections_source === 'unknown';
  const sectionsMap = new Map();

  for (const q of rawQuestions) {
    if (!playableSet.has(q.question_index)) {
      continue; // Skip non-playable / media_missing
    }

    const secName = isUnknownSections ? 'General' : (q.section_name || 'General');
    if (!sectionsMap.has(secName)) {
      sectionsMap.set(secName, {
        name: secName,
        questions: [],
      });
    }

    let parsedOptions = [];
    try {
      parsedOptions = JSON.parse(q.options_json || '[]');
    } catch {
      parsedOptions = [];
    }

    // Clean options: strictly id and text
    const cleanOptions = parsedOptions.map((opt) => ({
      id: opt.id,
      text_en: opt.text_en || opt.text || '',
      text_hi: opt.text_hi || '',
    }));

    sectionsMap.get(secName).questions.push({
      index: q.question_index,
      sectionName: secName,
      marks: Number(q.marks) || 0,
      negativeMarks: Number(q.negative_marks) || 0,
      isQualifying: Boolean(q.is_qualifying),
      questionEn: q.question_en || '',
      questionHi: q.question_hi || '',
      options: cleanOptions,
      subject: q.subject,
      topic: q.topic,
    });
  }

  const sections = Array.from(sectionsMap.values());

  res.json({
    attemptId: attempt.id,
    testId: attempt.test_id,
    title: test ? test.title : attempt.test_id,
    sections,
    totalQuestions: playableIndices.length,
  });
});

/**
 * PUT /api/attempts/:id/responses
 * Autosave endpoint: Idempotent response saving and server remaining-time sync
 */
router.put('/:id/responses', (req, res) => {
  const attemptId = Number(req.params.id);
  const { responses = [], currentQuestionIdx } = req.body || {};

  let attempt = usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }

  // Strict ownership check (Admins cannot alter student responses)
  if (attempt.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied: You cannot modify another user\'s attempt' });
  }

  if (attempt.status !== 'in_progress') {
    return res.status(400).json({ error: 'Attempt is already finalized and submitted' });
  }

  // Check deadline with 5-second network grace period
  const now = Date.now();
  if (attempt.deadline) {
    const deadlineMs = new Date(attempt.deadline).getTime();
    if (deadlineMs + 5000 < now) {
      // Time is fully up -> auto-finalize and reject future writes
      scoreAttempt(attempt.id, 'auto_submitted');
      return res.status(410).json({ error: 'Time is up. This attempt has been auto-submitted.' });
    }
  }

  const validStatuses = new Set(['not_visited', 'not_answered', 'answered', 'marked', 'answered_marked']);

  const updateStmt = usersDb.prepare(`
    UPDATE attempt_responses
    SET chosen_option = ?,
        status = ?,
        time_spent_seconds = time_spent_seconds + ?,
        visit_count = visit_count + ?,
        answer_changes = answer_changes + ?
    WHERE attempt_id = ? AND question_index = ?
  `);

  const saveBatch = usersDb.transaction(() => {
    for (const r of responses) {
      const qIdx = Number(r.questionIndex);
      if (!Number.isInteger(qIdx) || qIdx <= 0) continue;

      const chosen = (r.chosenOption === null || r.chosenOption === undefined) ? null : Number(r.chosenOption);
      const status = validStatuses.has(r.status) ? r.status : 'not_answered';
      const timeDelta = Math.max(0, Number(r.timeSpentDelta) || 0);
      const visitDelta = Math.max(0, Number(r.visitCountDelta) || 0);
      const answerChangeDelta = r.answerChanged ? 1 : 0;

      updateStmt.run(chosen, status, timeDelta, visitDelta, answerChangeDelta, attemptId, qIdx);
    }

    const nowIso = new Date().toISOString();
    usersDb.prepare(`
      UPDATE attempts
      SET last_autosave_at = ?,
          current_question_idx = COALESCE(?, current_question_idx)
      WHERE id = ?
    `).run(nowIso, currentQuestionIdx ? Number(currentQuestionIdx) : null, attemptId);
  });

  saveBatch();

  const secondsRemaining = computeSecondsRemaining(attempt.deadline);

  res.json({
    success: true,
    secondsRemaining,
    lastAutosaveAt: new Date().toISOString(),
  });
});

/**
 * POST /api/attempts/:id/submit
 * Finalize and score attempt
 */
router.post('/:id/submit', (req, res) => {
  const attemptId = Number(req.params.id);

  const attempt = usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }

  // Strict ownership check
  if (attempt.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied' });
  }

  // Double submit protection: idempotent response
  if (attempt.status === 'submitted' || attempt.status === 'auto_submitted') {
    return res.json({
      success: true,
      alreadySubmitted: true,
      attemptId: attempt.id,
      status: attempt.status,
    });
  }

  const scoredAttempt = scoreAttempt(attemptId, 'submitted');

  res.json({
    success: true,
    attemptId: scoredAttempt.id,
    status: scoredAttempt.status,
    submittedAt: scoredAttempt.submitted_at,
    totalScore: scoredAttempt.total_score,
    maxPossibleScore: scoredAttempt.max_possible_score,
  });
});

module.exports = router;
