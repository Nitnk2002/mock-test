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
          attempt: {
            id: existing.id,
            testId: existing.test_id,
            resumed: true,
          },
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
    attempt: {
      id: attemptId,
      testId: test.id,
      resumed: false,
    },
    secondsRemaining: effectiveDuration,
    startedAt: now.toISOString(),
    deadline: deadline.toISOString(),
  });
});

/**
 * GET /api/attempts
 * List candidate's past attempts (paginated)
 */
router.get('/', (req, res) => {
  const contentDb = getContentDb();
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const totalRow = usersDb.prepare(`
    SELECT COUNT(*) as count FROM attempts WHERE user_id = ?
  `).get(req.user.id);
  const total = totalRow ? totalRow.count : 0;

  const rows = usersDb.prepare(`
    SELECT id, test_id, test_version, mode, time_option, status,
           started_at, submitted_at, total_score, max_possible_score,
           correct_count, incorrect_count, unattempted_count,
           accuracy_pct, time_taken_seconds
    FROM attempts
    WHERE user_id = ?
    ORDER BY started_at DESC
    LIMIT ? OFFSET ?
  `).all(req.user.id, limit, offset);

  const testIds = Array.from(new Set(rows.map((r) => r.test_id)));
  const testMap = new Map();
  if (contentDb && testIds.length > 0) {
    const placeholders = testIds.map(() => '?').join(',');
    const testList = contentDb.prepare(`
      SELECT id, title, category, test_type, exam, duration_seconds
      FROM tests
      WHERE id IN (${placeholders})
    `).all(...testIds);
    for (const t of testList) {
      testMap.set(t.id, t);
    }
  }

  const attempts = rows.map((r) => {
    const testInfo = testMap.get(r.test_id);
    return {
      id: r.id,
      testId: r.test_id,
      testTitle: testInfo ? testInfo.title : r.test_id,
      category: testInfo ? testInfo.category : 'General',
      testType: testInfo ? testInfo.test_type : null,
      exam: testInfo ? testInfo.exam : null,
      mode: r.mode,
      status: r.status,
      startedAt: r.started_at,
      submittedAt: r.submitted_at,
      totalScore: r.total_score,
      maxPossibleScore: r.max_possible_score,
      correctCount: r.correct_count,
      incorrectCount: r.incorrect_count,
      unattemptedCount: r.unattempted_count,
      accuracyPct: r.accuracy_pct,
      timeTakenSeconds: r.time_taken_seconds,
    };
  });

  res.json({
    attempts,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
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
    SELECT id, title, sections_source, duration_seconds, language, languages
    FROM tests
    WHERE id = ? AND is_current = 1
  `).get(attempt.test_id);

  let testLanguages = [];
  try {
    testLanguages = JSON.parse(test?.languages || '[]');
  } catch {
    testLanguages = [];
  }
  if (!testLanguages.length && test?.language) {
    testLanguages = [test.language.toLowerCase().includes('hindi') ? 'hi' : 'en'];
  }
  if (!testLanguages.length) testLanguages = ['en'];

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

    // Clean options: strictly id and text with fallback to array index
    const cleanOptions = parsedOptions.map((opt, oIdx) => {
      const optId = (opt.id !== undefined && opt.id !== null) ? Number(opt.id) : (oIdx + 1);
      const textEn = opt.text_en || opt.en || opt.text || '';
      const textHi = opt.text_hi || opt.hi || '';
      return {
        id: optId,
        text_en: textEn,
        text_hi: textHi,
        textEn,
        textHi,
      };
    });

    const qEn = q.question_en || '';
    const qHi = q.question_hi || '';

    sectionsMap.get(secName).questions.push({
      index: q.question_index,
      sectionName: secName,
      marks: Number(q.marks) || 0,
      negativeMarks: Number(q.negative_marks) || 0,
      isQualifying: Boolean(q.is_qualifying),
      questionEn: qEn,
      questionHi: qHi,
      options: cleanOptions,
      subject: q.subject,
      topic: q.topic,
    });
  }

  const sections = Array.from(sectionsMap.values());
  const allQuestions = sections.flatMap((s) => s.questions);

  // Check if test is truly bilingual (both EN and HI content present)
  const hasEnContent = allQuestions.some((q) => q.questionEn.trim().length > 0 || q.options.some((o) => o.textEn.trim().length > 0));
  const hasHiContent = allQuestions.some((q) => q.questionHi.trim().length > 0 || q.options.some((o) => o.textHi.trim().length > 0));
  const isBilingual = hasEnContent && hasHiContent;
  const defaultLanguage = (hasHiContent && !hasEnContent) ? 'hi' : 'en';

  res.json({
    attemptId: attempt.id,
    testId: attempt.test_id,
    title: test ? test.title : attempt.test_id,
    languages: testLanguages,
    isBilingual,
    defaultLanguage,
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

  const checkSeqStmt = usersDb.prepare(`
    SELECT last_applied_seq FROM attempt_responses
    WHERE attempt_id = ? AND question_index = ?
  `);

  const updateFullStmt = usersDb.prepare(`
    UPDATE attempt_responses
    SET chosen_option = ?,
        status = ?,
        time_spent_seconds = time_spent_seconds + ?,
        visit_count = visit_count + ?,
        answer_changes = answer_changes + ?,
        last_applied_seq = MAX(COALESCE(last_applied_seq, 0), ?)
    WHERE attempt_id = ? AND question_index = ?
  `);

  const updateStateOnlyStmt = usersDb.prepare(`
    UPDATE attempt_responses
    SET chosen_option = ?,
        status = ?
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
      const clientSeq = Number(r.seq || 0);

      const existing = checkSeqStmt.get(attemptId, qIdx);
      if (clientSeq > 0 && existing && existing.last_applied_seq >= clientSeq) {
        // Retried packet: state is updated idempotently, but deltas are NOT double-counted
        updateStateOnlyStmt.run(chosen, status, attemptId, qIdx);
      } else {
        updateFullStmt.run(chosen, status, timeDelta, visitDelta, answerChangeDelta, clientSeq, attemptId, qIdx);
      }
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

/**
 * GET /api/attempts/:id/result
 * Scorecard and breakdown. Accessible only to owner, and only when submitted/auto-submitted.
 */
router.get('/:id/result', (req, res) => {
  const attemptId = Number(req.params.id);
  const contentDb = getContentDb();

  const attempt = usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }

  // 1. Strict ownership check
  if (attempt.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied to this attempt result' });
  }

  // 2. State check: must be submitted or auto-submitted
  if (attempt.status !== 'submitted' && attempt.status !== 'auto_submitted') {
    return res.status(409).json({ error: 'Attempt is still in progress. Result is not available until submitted.' });
  }

  const test = contentDb ? contentDb.prepare(`
    SELECT title, category, test_type, exam, tier, duration_seconds,
           playable_questions, playable_marks, sections_source
    FROM tests WHERE id = ?
  `).get(attempt.test_id) : null;

  // Section scores
  const sectionScores = usersDb.prepare(`
    SELECT section_name, correct, incorrect, unattempted, score, time_spent_seconds, is_qualifying
    FROM attempt_section_scores
    WHERE attempt_id = ?
    ORDER BY is_qualifying ASC, section_name ASC
  `).all(attemptId);

  const sections = sectionScores.map((s) => {
    const attempted = (s.correct || 0) + (s.incorrect || 0);
    const totalQ = attempted + (s.unattempted || 0);
    return {
      name: s.section_name,
      correct: s.correct || 0,
      incorrect: s.incorrect || 0,
      unattempted: s.unattempted || 0,
      totalQuestions: totalQ,
      score: s.score || 0,
      timeSpentSeconds: s.time_spent_seconds || 0,
      accuracyPct: attempted > 0 ? Number(((s.correct / attempted) * 100).toFixed(1)) : 0,
      attemptRatePct: totalQ > 0 ? Number(((attempted / totalQ) * 100).toFixed(1)) : 0,
      isQualifying: Boolean(s.is_qualifying),
    };
  });

  // Group benchmark: aggregate across each user's single BEST attempt for this test in users.db
  const benchmark = usersDb.prepare(`
    WITH user_best AS (
      SELECT user_id,
             MAX(total_score) AS best_score,
             MIN(time_taken_seconds) AS best_time
      FROM attempts
      WHERE test_id = ? AND status IN ('submitted', 'auto_submitted')
      GROUP BY user_id
    )
    SELECT COUNT(*) AS totalCandidates,
           AVG(best_score) AS avgScore,
           MAX(best_score) AS maxScore
    FROM user_best
  `).get(attempt.test_id);

  const bestScores = usersDb.prepare(`
    WITH user_best AS (
      SELECT user_id,
             MAX(total_score) AS best_score
      FROM attempts
      WHERE test_id = ? AND status IN ('submitted', 'auto_submitted')
      GROUP BY user_id
    )
    SELECT best_score FROM user_best ORDER BY best_score ASC
  `).all(attempt.test_id).map((r) => r.best_score);

  const userBestScore = usersDb.prepare(`
    SELECT MAX(total_score) AS best
    FROM attempts
    WHERE test_id = ? AND user_id = ? AND status IN ('submitted', 'auto_submitted')
  `).get(attempt.test_id, req.user.id)?.best ?? attempt.total_score;

  let percentileRank = 100.0;
  const N = bestScores.length;
  if (N > 1) {
    const countStrictlyBelow = bestScores.filter((s) => s < userBestScore).length;
    const countTies = bestScores.filter((s) => s === userBestScore).length;
    // Standard mid-rank percentile formula: ((countStrictlyBelow + 0.5 * countTies) / N) * 100
    percentileRank = Number((((countStrictlyBelow + 0.5 * countTies) / N) * 100).toFixed(1));
  }

  const attemptedCount = (attempt.correct_count || 0) + (attempt.incorrect_count || 0);
  const totalPlayable = attemptedCount + (attempt.unattempted_count || 0);
  const accuracy = attemptedCount > 0 ? Number(((attempt.correct_count / attemptedCount) * 100).toFixed(1)) : 0;
  const attemptRate = totalPlayable > 0 ? Number(((attemptedCount / totalPlayable) * 100).toFixed(1)) : 0;

  res.json({
    attemptId: attempt.id,
    testId: attempt.test_id,
    testTitle: test ? test.title : attempt.test_id,
    category: test ? test.category : 'General',
    testType: test ? test.test_type : null,
    status: attempt.status,
    startedAt: attempt.started_at,
    submittedAt: attempt.submitted_at,
    totalScore: attempt.total_score,
    maxMarks: attempt.max_possible_score,
    qualifyingScore: attempt.qualifying_score,
    correctCount: attempt.correct_count || 0,
    incorrectCount: attempt.incorrect_count || 0,
    unattemptedCount: attempt.unattempted_count || 0,
    attemptedCount,
    playableQuestions: totalPlayable,
    accuracy,
    attemptRate,
    positiveMarks: attempt.positive_marks || 0,
    negativeMarksLost: attempt.negative_marks_total || 0,
    totalTimeUsed: attempt.time_taken_seconds || 0,
    sections,
    benchmark: {
      totalAttempts: benchmark?.totalAttempts || 1,
      averageScore: benchmark?.avgScore ? Number(benchmark.avgScore.toFixed(2)) : attempt.total_score,
      highestScore: benchmark?.maxScore ?? attempt.total_score,
      percentileRank,
    },
  });
});

/**
 * GET /api/attempts/:id/review
 * Paginated question review with answer keys and solutions.
 * Accessible only after submission.
 */
router.get('/:id/review', (req, res) => {
  const attemptId = Number(req.params.id);
  const contentDb = getContentDb();

  const attempt = usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }

  // 1. Strict ownership check
  if (attempt.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied to review this attempt' });
  }

  // 2. Submission check: strictly forbidden during exam
  if (attempt.status !== 'submitted' && attempt.status !== 'auto_submitted') {
    return res.status(409).json({ error: 'Exam is in progress. Review with solutions is only available after submission.' });
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const filter = (req.query.filter || 'all').toLowerCase(); // 'all' | 'correct' | 'wrong' | 'skipped' | 'marked'
  const sectionFilter = req.query.section || '';

  // Student responses from users.db
  const responses = usersDb.prepare(`
    SELECT question_index, chosen_option, is_correct, status, time_spent_seconds, visit_count, section_name
    FROM attempt_responses
    WHERE attempt_id = ?
  `).all(attemptId);

  const responseMap = new Map();
  for (const r of responses) {
    responseMap.set(r.question_index, r);
  }

  // Question bookmarks for this user and test
  const bookmarkRows = usersDb.prepare(`
    SELECT question_index FROM question_bookmarks
    WHERE user_id = ? AND test_id = ?
  `).all(req.user.id, attempt.test_id);
  const bookmarkSet = new Set(bookmarkRows.map((b) => b.question_index));

  // Ground truth questions from content.db
  const playableIndices = JSON.parse(attempt.question_set_json || '[]');
  const playableSet = new Set(playableIndices);

  const rawQuestions = contentDb.prepare(`
    SELECT question_index, section_name, marks, negative_marks, is_qualifying,
           question_en, question_hi, options_json, correct_option_id, no_key,
           media_missing, solution_html, subject, topic
    FROM questions
    WHERE test_id = ? AND test_version = ?
    ORDER BY question_index ASC
  `).all(attempt.test_id, attempt.test_version);

  // Compute filter counts across all playable questions
  let countCorrect = 0;
  let countWrong = 0;
  let countSkipped = 0;
  let countMarked = 0;
  let countBookmarked = 0;

  const palette = [];
  const combinedQuestions = [];

  for (const q of rawQuestions) {
    if (!playableSet.has(q.question_index)) continue;

    const resp = responseMap.get(q.question_index);
    const chosenOption = resp ? resp.chosen_option : null;
    const isCorrect = resp ? resp.is_correct : null;
    const respStatus = resp ? resp.status : 'not_visited';
    const isMarked = respStatus === 'marked' || respStatus === 'answered_marked';
    const isBookmarked = bookmarkSet.has(q.question_index);

    if (isCorrect === 1) countCorrect++;
    else if (isCorrect === 0) countWrong++;
    else countSkipped++;

    if (isMarked) countMarked++;
    if (isBookmarked) countBookmarked++;

    // Add to full review palette
    palette.push({
      index: q.question_index,
      sectionName: q.section_name || 'General',
      isCorrect,
      isMarked,
      isBookmarked,
      status: respStatus,
    });

    // Check filter match
    if (filter === 'correct' && isCorrect !== 1) continue;
    if (filter === 'wrong' && isCorrect !== 0) continue;
    if (filter === 'skipped' && (isCorrect !== null || chosenOption !== null)) continue;
    if (filter === 'marked' && !isMarked) continue;
    if (filter === 'bookmarked' && !isBookmarked) continue;

    const secName = q.section_name || 'General';
    if (sectionFilter && secName.toLowerCase() !== sectionFilter.toLowerCase()) {
      continue;
    }

    let parsedOptions = [];
    try {
      parsedOptions = JSON.parse(q.options_json || '[]');
    } catch {
      parsedOptions = [];
    }

    combinedQuestions.push({
      index: q.question_index,
      sectionName: secName,
      marks: Number(q.marks) || 0,
      negativeMarks: Number(q.negative_marks) || 0,
      isQualifying: Boolean(q.is_qualifying),
      questionEn: q.question_en || '',
      questionHi: q.question_hi || '',
      options: parsedOptions.map((opt, oIdx) => {
        const optId = (opt.id !== undefined && opt.id !== null) ? Number(opt.id) : (oIdx + 1);
        const textEn = opt.textEn || opt.text_en || opt.en || opt.text || '';
        const textHi = opt.textHi || opt.text_hi || opt.hi || '';
        return {
          id: optId,
          textEn,
          textHi,
          text_en: textEn,
          text_hi: textHi,
        };
      }),
      userSelectedOption: chosenOption,
      correctOptionId: q.correct_option_id !== null ? Number(q.correct_option_id) : null,
      isCorrect,
      isBookmarked,
      status: respStatus,
      timeSpentSeconds: resp ? resp.time_spent_seconds : 0,
      visitCount: resp ? resp.visit_count : 0,
      solutionHtml: q.solution_html || '',
      noKey: Boolean(q.no_key),
      subject: q.subject,
      topic: q.topic,
    });
  }

  const total = combinedQuestions.length;
  const offset = (page - 1) * limit;
  const paginated = combinedQuestions.slice(offset, offset + limit);

  res.json({
    attemptId: attempt.id,
    testId: attempt.test_id,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
    summary: {
      total: playableIndices.length,
      correct: countCorrect,
      wrong: countWrong,
      skipped: countSkipped,
      marked: countMarked,
      bookmarked: countBookmarked,
    },
    palette,
    questions: paginated,
  });
});

module.exports = router;
