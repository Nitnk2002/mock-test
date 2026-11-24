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
 * Grace window (ms) during which an autosave for a section that JUST expired is still accepted
 * (network latency of the final flush). Applies only to sections closed by expiry, never to
 * sections closed with "Submit Section".
 */
const SECTION_GRACE_MS = 5000;

function parseSectionTimings(attempt) {
  try {
    const arr = JSON.parse(attempt.section_timings_json || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function computeSectionalTotalRemaining(attempt, secRemaining) {
  const secs = parseSectionTimings(attempt);
  const curIdx = attempt.current_section_idx || 0;
  const future = secs.slice(curIdx + 1).reduce((sum, s) => sum + (Number(s.durationSeconds) || 0), 0);
  return Math.max(0, (secRemaining || 0) + future);
}

/**
 * PURE: where is a sectional attempt at server time nowMs? Applies every elapsed section in order,
 * chained on the previous section's deadline (not on the time of this request).
 * Returns { sections, currentIdx, sectionDeadlineMs, finished, moved,
 *           lastClosedIdx, lastClosedAtMs }   (lastClosed* = most recent section closed BY EXPIRY, or null)
 */
function resolveSectionalPosition(attempt, nowMs) {
  const sections = parseSectionTimings(attempt);
  let currentIdx = attempt.current_section_idx || 0;
  let sectionDeadlineMs = new Date(attempt.section_deadline).getTime();
  let lastClosedIdx = null;
  let lastClosedAtMs = null;
  let moved = false;
  let finished = false;

  if (attempt.prev_section_closed_at && attempt.prev_section_idx !== null && attempt.prev_section_idx !== undefined) {
    lastClosedIdx = attempt.prev_section_idx;
    lastClosedAtMs = new Date(attempt.prev_section_closed_at).getTime();
  }

  while (nowMs >= sectionDeadlineMs && currentIdx < sections.length) {
    lastClosedIdx = currentIdx;
    lastClosedAtMs = sectionDeadlineMs;
    currentIdx++;
    moved = true;
    if (currentIdx >= sections.length) {
      finished = true;
      break;
    }
    sectionDeadlineMs += (sections[currentIdx].durationSeconds || 900) * 1000;
  }
  return { sections, currentIdx, sectionDeadlineMs, finished, moved, lastClosedIdx, lastClosedAtMs };
}

/**
 * Synchronize sectional timing state for sectional attempts.
 * Auto-advances every expired section in order (even if the browser was closed), using server time only,
 * and auto-submits + scores when the last section ends.
 */
function syncSectionalState(attempt) {
  if (!attempt || attempt.timing_mode !== 'sectional' || attempt.status !== 'in_progress') {
    return attempt;
  }
  const pos = resolveSectionalPosition(attempt, Date.now());
  if (pos.sections.length === 0) return attempt;
  if (pos.finished) {
    return scoreAttempt(attempt.id, 'auto_submitted');
  }
  if (pos.moved) {
    const curSec = pos.sections[pos.currentIdx];
    const newStartedAt = new Date(pos.sectionDeadlineMs - ((curSec.durationSeconds || 900) * 1000)).toISOString();
    const newDeadline = new Date(pos.sectionDeadlineMs).toISOString();
    const futureSecs = pos.sections.slice(pos.currentIdx + 1).reduce((sum, s) => sum + (Number(s.durationSeconds) || 900), 0);
    const newTotalDeadline = new Date(pos.sectionDeadlineMs + futureSecs * 1000).toISOString();
    usersDb.prepare(`
      UPDATE attempts
      SET current_section_idx = ?,
          section_started_at = ?,
          section_deadline = ?,
          deadline = ?,
          prev_section_idx = ?,
          prev_section_closed_at = ?
      WHERE id = ?
    `).run(pos.currentIdx, newStartedAt, newDeadline, newTotalDeadline, pos.lastClosedIdx, new Date(pos.lastClosedAtMs).toISOString(), attempt.id);
    return usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attempt.id);
  }
  return attempt;
}

/** Map question_index -> section index for a sectional attempt (by section name). Cached per test version. */
const questionSectionCache = new Map();
function getQuestionSectionIdxMap(contentDb, attempt, sections) {
  const key = `${attempt.test_id}@${attempt.test_version}`;
  let nameMap = questionSectionCache.get(key);
  if (!nameMap) {
    nameMap = new Map();
    const rows = contentDb.prepare('SELECT question_index, section_name FROM questions WHERE test_id = ? AND test_version = ?')
      .all(attempt.test_id, attempt.test_version);
    for (const r of rows) nameMap.set(r.question_index, r.section_name || 'General');
    if (questionSectionCache.size > 20) questionSectionCache.clear();
    questionSectionCache.set(key, nameMap);
  }
  const idxByName = new Map();
  sections.forEach((s, i) => { if (!idxByName.has(s.name)) idxByName.set(s.name, i); });
  return (qIdx) => {
    const name = nameMap.get(qIdx);
    return name === undefined ? -1 : (idxByName.has(name) ? idxByName.get(name) : -1);
  };
}

/**
 * Lazy check to auto-finalize an attempt if its deadline has expired
 */
function autoFinalizeIfExpired(attempt) {
  if (!attempt || attempt.status !== 'in_progress') return attempt;

  if (attempt.timing_mode === 'sectional') {
    attempt = syncSectionalState(attempt);
    if (attempt.status !== 'in_progress') return attempt;
  }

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

  // Check if expired / advance section
  attempt = autoFinalizeIfExpired(attempt);
  if (attempt.status !== 'in_progress') {
    return res.json({ activeAttempt: null });
  }

  const test = contentDb ? contentDb.prepare('SELECT title FROM tests WHERE id = ?').get(attempt.test_id) : null;
  const isSectional = attempt.timing_mode === 'sectional';
  const secRemaining = (isSectional && attempt.section_deadline)
    ? computeSecondsRemaining(attempt.section_deadline)
    : null;
  const totalSecondsRemaining = isSectional
    ? computeSectionalTotalRemaining(attempt, secRemaining)
    : computeSecondsRemaining(attempt.deadline);

  res.json({
    activeAttempt: {
      id: attempt.id,
      testId: attempt.test_id,
      testTitle: test ? test.title : attempt.test_id,
      timingMode: attempt.timing_mode || 'overall',
      currentSectionIdx: attempt.current_section_idx || 0,
      secondsRemaining: isSectional ? secRemaining : totalSecondsRemaining,
      sectionSecondsRemaining: secRemaining,
      totalSecondsRemaining,
      startedAt: attempt.started_at,
      deadline: attempt.deadline,
      sectionDeadline: attempt.section_deadline,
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
        const isSec = existing.timing_mode === 'sectional';
        const secRemaining = (isSec && existing.section_deadline)
          ? computeSecondsRemaining(existing.section_deadline)
          : null;
        const totalRemaining = isSec
          ? computeSectionalTotalRemaining(existing, secRemaining)
          : computeSecondsRemaining(existing.deadline);

        return res.json({
          resumed: true,
          attemptId: existing.id,
          attempt: {
            id: existing.id,
            testId: existing.test_id,
            resumed: true,
          },
          timingMode: existing.timing_mode || 'overall',
          currentSectionIdx: existing.current_section_idx || 0,
          secondsRemaining: isSec ? secRemaining : totalRemaining,
          sectionSecondsRemaining: secRemaining,
          totalSecondsRemaining: totalRemaining,
          startedAt: existing.started_at,
          deadline: existing.deadline,
          sectionDeadline: existing.section_deadline,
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
           duration_seconds, duration_source, sections_source, timing_mode
    FROM tests
    WHERE id = ? AND is_current = 1
  `).get(testId);

  if (!test) {
    return res.status(404).json({ error: `Mock test '${testId}' not found` });
  }

  // Check admin overrides for duration and timing mode
  const override = usersDb.prepare('SELECT duration_seconds, timing_mode, section_durations_json FROM test_overrides WHERE test_id = ?').get(testId);
  const effectiveDuration = (override && override.duration_seconds) ? override.duration_seconds : test.duration_seconds;
  let timingMode = (override && override.timing_mode) || test.timing_mode || 'overall';

  // 3. Fetch playable question indexes (strictly media_missing = 0)
  const playableQuestions = contentDb.prepare(`
    SELECT question_index, section_name
    FROM questions
    WHERE test_id = ? AND test_version = ? AND media_missing = 0 AND unplayable_reason IS NULL
    ORDER BY question_index ASC
  `).all(test.id, test.version);

  const playableIndices = playableQuestions.map((q) => q.question_index);
  if (playableIndices.length === 0) {
    return res.status(400).json({ error: 'This test contains no playable questions' });
  }

  const now = new Date();
  let deadline = new Date(now.getTime() + effectiveDuration * 1000);
  let sectionStartedAt = null;
  let sectionDeadline = null;
  let sectionTimingsJson = null;

  if (timingMode === 'sectional') {
    const rawSections = contentDb.prepare(`
      SELECT section_index, name, first_q, last_q, duration_seconds
      FROM test_sections
      WHERE test_id = ? AND test_version = ?
      ORDER BY section_index ASC
    `).all(test.id, test.version);

    let parsedOverrideDurations = {};
    if (override && override.section_durations_json) {
      try { parsedOverrideDurations = JSON.parse(override.section_durations_json); } catch {}
    }

    let secList = rawSections;
    if (secList.length === 0) {
      const distinctSecs = Array.from(new Set(playableQuestions.map(q => q.section_name || 'General')));
      secList = distinctSecs.map((name, idx) => ({ section_index: idx, name, duration_seconds: null }));
    }

    // Count playable questions per section (by section name) and drop sections with nothing to play
    const playableBySection = new Map();
    for (const q of playableQuestions) {
      const nm = q.section_name || 'General';
      playableBySection.set(nm, (playableBySection.get(nm) || 0) + 1);
    }
    secList = secList
      .map((s) => ({ ...s, playableCount: playableBySection.get(s.name) || 0 }))
      .filter((s) => s.playableCount > 0);

    if (secList.length < 2) {
      // Fewer than two playable sections cannot be sectional: fall back to overall timing
      timingMode = 'overall';
    } else {
      // Default for sections without a stored duration: proportional to playable questions, remainder to last
      const needDefault = secList.some((s) => !(parsedOverrideDurations[s.name] || s.duration_seconds));
      let proportional = null;
      if (needDefault) {
        const totalPlayable = secList.reduce((a, s) => a + s.playableCount, 0);
        proportional = secList.map((s) => Math.round((effectiveDuration * s.playableCount) / totalPlayable));
        proportional[proportional.length - 1] = effectiveDuration - proportional.slice(0, -1).reduce((a, b) => a + b, 0);
      }
      const sectionTimings = secList.map((s, idx) => {
        const dur = parsedOverrideDurations[s.name] || s.duration_seconds || proportional[idx];
        return {
          sectionIdx: idx,
          name: s.name,
          durationSeconds: dur,
          questionCount: s.playableCount,
        };
      });

      const totalSectionalDuration = sectionTimings.reduce((sum, s) => sum + s.durationSeconds, 0);
      const sec0Duration = sectionTimings[0].durationSeconds;

      sectionStartedAt = now.toISOString();
      sectionDeadline = new Date(now.getTime() + sec0Duration * 1000).toISOString();
      deadline = new Date(now.getTime() + totalSectionalDuration * 1000);
      sectionTimingsJson = JSON.stringify(sectionTimings);
    }
  }

  // 4. Create new attempt in users.db
  const insertAttemptStmt = usersDb.prepare(`
    INSERT INTO attempts (
      user_id, test_id, test_version, mode, time_option, status,
      started_at, deadline, last_autosave_at, current_question_idx,
      max_possible_score, question_set_json, created_at,
      timing_mode, current_section_idx, section_started_at, section_deadline, section_timings_json
    ) VALUES (?, ?, ?, 'full', 'standard', 'in_progress', ?, ?, ?, 1, ?, ?, ?, ?, 0, ?, ?, ?)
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
    now.toISOString(),
    timingMode,
    sectionStartedAt,
    sectionDeadline,
    sectionTimingsJson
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

  const secRemaining = (timingMode === 'sectional' && sectionDeadline)
    ? Math.max(0, Math.round((new Date(sectionDeadline).getTime() - now.getTime()) / 1000))
    : effectiveDuration;

  res.status(201).json({
    resumed: false,
    attemptId,
    attempt: {
      id: attemptId,
      testId: test.id,
      resumed: false,
    },
    timingMode,
    currentSectionIdx: 0,
    secondsRemaining: secRemaining,
    sectionSecondsRemaining: (timingMode === 'sectional') ? secRemaining : null,
    totalSecondsRemaining: Math.max(0, Math.round((deadline.getTime() - now.getTime()) / 1000)),
    startedAt: now.toISOString(),
    deadline: deadline.toISOString(),
    sectionDeadline,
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
  const isSectional = attempt.timing_mode === 'sectional';
  const secSecondsRemaining = (isSectional && attempt.section_deadline) ? computeSecondsRemaining(attempt.section_deadline) : null;
  const totalSecondsRemaining = isSectional
    ? computeSectionalTotalRemaining(attempt, secSecondsRemaining)
    : computeSecondsRemaining(attempt.deadline);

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
      timingMode: attempt.timing_mode || 'overall',
      currentSectionIdx: attempt.current_section_idx || 0,
      prevSectionIdx: attempt.prev_section_idx ?? null,
      prevSectionClosedAt: attempt.prev_section_closed_at || null,
      startedAt: attempt.started_at,
      deadline: attempt.deadline,
      sectionDeadline: attempt.section_deadline,
      secondsRemaining: isSectional ? secSecondsRemaining : totalSecondsRemaining,
      sectionSecondsRemaining: secSecondsRemaining,
      totalSecondsRemaining,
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

  let attempt = usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }

  // Strict ownership check
  if (attempt.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied to this attempt' });
  }

  // Sync sectional progression or auto-finalize if expired
  attempt = autoFinalizeIfExpired(attempt);
  if (attempt.status !== 'in_progress') {
    return res.status(410).json({ error: 'This attempt has already been submitted or auto-submitted', attemptId: attempt.id, status: attempt.status });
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
      const optId = (opt.id !== undefined && opt.id !== null) ? Number(opt.id) : oIdx;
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
      negativeMarks: Math.abs(Number(q.negative_marks) || 0),
      isQualifying: Boolean(q.is_qualifying),
      questionEn: qEn,
      questionHi: qHi,
      options: cleanOptions,
      subject: q.subject,
      topic: q.topic,
    });
  }

  const isSectional = attempt.timing_mode === 'sectional';
  const currentSecIdx = attempt.current_section_idx || 0;
  const sectionTimingsList = isSectional ? parseSectionTimings(attempt) : [];

  if (isSectional && (req.query.sectionIdx !== undefined || req.query.section !== undefined)) {
    let reqIdx = -1;
    if (req.query.sectionIdx !== undefined) {
      reqIdx = Number(req.query.sectionIdx);
    } else if (req.query.section !== undefined) {
      const sVal = String(req.query.section);
      if (/^\d+$/.test(sVal)) reqIdx = Number(sVal);
      else reqIdx = sectionTimingsList.findIndex((s) => s.name === sVal);
    }
    if (reqIdx !== currentSecIdx) {
      return res.status(403).json({
        error: 'Cannot read locked or finished section',
        currentSectionIdx: currentSecIdx,
      });
    }
  }

  const orderedEntries = (isSectional && sectionTimingsList.length > 0)
    ? sectionTimingsList.map((t) => sectionsMap.get(t.name) || { name: t.name, questions: [] })
    : Array.from(sectionsMap.values());

  let sections = orderedEntries.map((s, idx) => ({
    ...s,
    sectionIndex: idx,
    isLocked: isSectional ? (idx !== currentSecIdx) : false,
    isCompleted: isSectional ? (idx < currentSecIdx) : false,
  }));
  const allQuestions = sections.flatMap((s) => s.questions);

  // Check if test is truly bilingual (both EN and HI content present AND test is marked bilingual)
  const hasEnContent = allQuestions.some((q) => (q.questionEn || '').trim().length > 0 || (Array.isArray(q.options) && q.options.some((o) => (o.textEn || '').trim().length > 0)));
  const hasHiContent = allQuestions.some((q) => (q.questionHi || '').trim().length > 0 || (Array.isArray(q.options) && q.options.some((o) => (o.textHi || '').trim().length > 0)));
  const isBilingual = Boolean(test && (test.language === 'Bilingual' || (test.languages && test.languages.includes('en') && test.languages.includes('hi')))) && hasEnContent && hasHiContent;
  const defaultLanguage = (test && test.language === 'Hindi') ? 'hi' : 'en';

  if (isSectional) {
    // SERVER-ENFORCED LOCKING: question content of locked (future) and finished (past) sections is NEVER sent.
    sections = sections.map((s, idx) => {
      const timing = sectionTimingsList[idx] || {};
      const base = {
        name: s.name,
        sectionIndex: idx,
        isLocked: idx !== currentSecIdx,
        isCompleted: idx < currentSecIdx,
        state: idx < currentSecIdx ? 'finished' : (idx === currentSecIdx ? 'current' : 'locked'),
        durationSeconds: timing.durationSeconds || null,
        questionCount: s.questions.length,
        questionIndexes: s.questions.map((q) => q.index),
      };
      return idx === currentSecIdx ? { ...base, questions: s.questions } : { ...base, questions: [] };
    });
  }

  const secRemaining = (isSectional && attempt.section_deadline)
    ? computeSecondsRemaining(attempt.section_deadline)
    : null;
  const totalSecondsRemaining = isSectional
    ? computeSectionalTotalRemaining(attempt, secRemaining)
    : computeSecondsRemaining(attempt.deadline);

  res.json({
    attemptId: attempt.id,
    testId: attempt.test_id,
    title: test ? test.title : attempt.test_id,
    languages: testLanguages,
    isBilingual,
    defaultLanguage,
    timingMode: attempt.timing_mode || 'overall',
    currentSectionIdx: isSectional ? currentSecIdx : 0,
    sectionSecondsRemaining: secRemaining,
    totalSecondsRemaining,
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
  const { currentQuestionIdx } = req.body || {};
  let { responses = [] } = req.body || {};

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
  const isSectionalAttempt = attempt.timing_mode === 'sectional';
  let sectionalRejected = [];
  if (isSectionalAttempt) {
    // SERVER-ENFORCED SECTION LOCKING (server time only).
    // A write is accepted only for the CURRENT section, or for the section that JUST expired (grace window).
    const nowMs = Date.now();
    const pos = resolveSectionalPosition(attempt, nowMs);
    const contentDbForSec = getContentDb();
    const sectionOfQ = contentDbForSec ? getQuestionSectionIdxMap(contentDbForSec, attempt, pos.sections) : () => -1;
    const allowed = [];
    for (const r of responses) {
      const sIdx = sectionOfQ(Number(r.questionIndex));
      const isCurrent = !pos.finished && sIdx === pos.currentIdx;
      const inGrace = sIdx === pos.lastClosedIdx && pos.lastClosedAtMs !== null && nowMs <= pos.lastClosedAtMs + SECTION_GRACE_MS;
      if (sIdx >= 0 && (isCurrent || inGrace)) allowed.push(r);
      else sectionalRejected.push(Number(r.questionIndex));
    }
    if (allowed.length === 0 && responses.length > 0) {
      // Persist any elapsed sections / auto-submit, then reject
      const synced = autoFinalizeIfExpired(attempt);
      const finalized = synced.status !== 'in_progress';
      return res.status(finalized ? 410 : 403).json({
        error: finalized
          ? 'Time is up. This attempt has been auto-submitted.'
          : 'This section is locked or finished; answers can no longer be saved to it',
        rejectedQuestionIndexes: sectionalRejected,
        currentSectionIdx: synced.current_section_idx || 0,
        status: synced.status,
      });
    }
    responses = allowed;
  } else {
    attempt = autoFinalizeIfExpired(attempt);

    if (attempt.status !== 'in_progress') {
      return res.status(410).json({ error: 'Attempt is already finalized and submitted' });
    }

    const now = Date.now();
    if (attempt.deadline) {
      const deadlineMs = new Date(attempt.deadline).getTime();
      if (deadlineMs + 5000 < now) {
        // Time is fully up -> auto-finalize and reject future writes
        scoreAttempt(attempt.id, 'auto_submitted');
        return res.status(410).json({ error: 'Time is up. This attempt has been auto-submitted.' });
      }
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

  if (isSectionalAttempt) {
    // Persist any elapsed sections now (answers saved above, inside the grace window, are already counted)
    attempt = autoFinalizeIfExpired(attempt);
    if (attempt.status !== 'in_progress') {
      return res.status(200).json({
        success: true,
        autoSubmitted: true,
        timingMode: attempt.timing_mode || 'sectional',
        currentSectionIdx: attempt.current_section_idx || 0,
        status: attempt.status,
        rejectedQuestionIndexes: sectionalRejected,
        lastAutosaveAt: new Date().toISOString(),
      });
    }
  }

  const isSec = attempt.timing_mode === 'sectional';
  const curIdx = isSec ? (attempt.current_section_idx || 0) : 0;
  const secRemaining = (isSec && attempt.section_deadline) ? computeSecondsRemaining(attempt.section_deadline) : null;
  const totalRemaining = isSec
    ? computeSectionalTotalRemaining(attempt, secRemaining)
    : computeSecondsRemaining(attempt.deadline);
  const curSecName = isSec ? (parseSectionTimings(attempt)[curIdx]?.name || null) : null;

  res.json({
    success: true,
    timingMode: attempt.timing_mode || 'overall',
    secondsRemaining: isSec ? secRemaining : totalRemaining,
    sectionSecondsRemaining: secRemaining,
    totalSecondsRemaining: totalRemaining,
    currentSectionIdx: curIdx,
    sectionName: curSecName,
    rejectedQuestionIndexes: sectionalRejected,
    lastAutosaveAt: new Date().toISOString(),
  });
});

/**
 * POST /api/attempts/:id/section-submit
 * Submit the current section early and advance to the next section.
 * Unused time from the section is NOT carried over.
 * Submitting the last section finishes and scores the entire test.
 */
router.post('/:id/section-submit', (req, res) => {
  const attemptId = Number(req.params.id);

  let attempt = usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }

  if (attempt.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied' });
  }

  attempt = autoFinalizeIfExpired(attempt);

  if (attempt.status !== 'in_progress') {
    return res.status(409).json({ error: 'Attempt is already finalized and submitted' });
  }

  if (attempt.timing_mode !== 'sectional') {
    return res.status(400).json({ error: 'Section submit is only available for sectional tests' });
  }

  let sections = [];
  try {
    sections = JSON.parse(attempt.section_timings_json || '[]');
  } catch {
    sections = [];
  }

  const currentIdx = attempt.current_section_idx || 0;
  const nextIdx = currentIdx + 1;
  const now = new Date();

  // Stale-click guard: if the client thinks it is in a different section (e.g. the section auto-advanced
  // while the confirm dialog was open), do NOT skip the new section; just report where we are.
  const claimedIdx = req.body && req.body.sectionIdx;
  if (claimedIdx !== undefined && claimedIdx !== null && Number(claimedIdx) !== currentIdx) {
    return res.json({
      success: false,
      stale: true,
      testFinished: false,
      currentSectionIdx: currentIdx,
      sectionName: sections[currentIdx] ? sections[currentIdx].name : null,
      sectionSecondsRemaining: computeSecondsRemaining(attempt.section_deadline),
      totalSecondsRemaining: computeSecondsRemaining(attempt.deadline),
    });
  }
  if (nextIdx >= sections.length) {
    // Last section submitted -> finish entire test
    const scoredAttempt = scoreAttempt(attemptId, 'submitted');
    return res.json({
      success: true,
      testFinished: true,
      attemptId: scoredAttempt.id,
      status: scoredAttempt.status,
      totalScore: scoredAttempt.total_score,
      maxPossibleScore: scoredAttempt.max_possible_score,
    });
  }

  // Advance to next section: starts RIGHT NOW (unused time from previous section NOT carried over)
  const nextSection = sections[nextIdx];
  const nextSecDuration = nextSection.durationSeconds || 900;
  const newSectionStartedAt = now.toISOString();
  const newSectionDeadline = new Date(now.getTime() + nextSecDuration * 1000).toISOString();

  // Recompute total remaining test deadline = now + sum of remaining sections durations
  const remainingSecsDuration = sections.slice(nextIdx).reduce((sum, s) => sum + (s.durationSeconds || 900), 0);
  const newTotalDeadline = new Date(now.getTime() + remainingSecsDuration * 1000).toISOString();

  usersDb.prepare(`
    UPDATE attempts
    SET current_section_idx = ?,
        section_started_at = ?,
        section_deadline = ?,
        deadline = ?,
        prev_section_idx = NULL,
        prev_section_closed_at = NULL
    WHERE id = ?
  `).run(nextIdx, newSectionStartedAt, newSectionDeadline, newTotalDeadline, attemptId);

  res.json({
    success: true,
    testFinished: false,
    currentSectionIdx: nextIdx,
    sectionName: nextSection.name,
    sectionSecondsRemaining: nextSecDuration,
    totalSecondsRemaining: remainingSecsDuration,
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
    isBilingual: Boolean(test && (test.language === 'Bilingual' || (test.languages && test.languages.includes('en') && test.languages.includes('hi')))),
    defaultLanguage: (test && test.language === 'Hindi') ? 'hi' : 'en',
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
      negativeMarks: Math.abs(Number(q.negative_marks) || 0),
      isQualifying: Boolean(q.is_qualifying),
      questionEn: q.question_en || '',
      questionHi: q.question_hi || '',
      options: parsedOptions.map((opt, oIdx) => {
        const optId = (opt.id !== undefined && opt.id !== null) ? Number(opt.id) : oIdx;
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
