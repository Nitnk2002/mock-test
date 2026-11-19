const { getContentDb, usersDb } = require('../db/connection');

/**
 * Server-side scoring service
 * Accurately scores student attempts against ground truth keys from content.db
 * Handles:
 * - Playable questions only
 * - Positive and negative marks per question
 * - CGL Tier-2 Merit (130Q) vs Qualifying (20Q Computer) separation
 * - Copies normalized section_name and subject (if original/title) into attempt_responses
 */
function scoreAttempt(attemptId, submittedStatus = 'submitted') {
  const contentDb = getContentDb();
  if (!contentDb) {
    throw new Error('Content database not available for scoring');
  }

  const attempt = usersDb.prepare(`
    SELECT id, user_id, test_id, test_version, started_at, deadline,
           status, question_set_json
    FROM attempts
    WHERE id = ?
  `).get(attemptId);

  if (!attempt) {
    throw new Error(`Attempt ${attemptId} not found`);
  }

  if (attempt.status === 'submitted' || attempt.status === 'auto_submitted') {
    return attempt; // Already scored
  }

  const now = new Date();
  const playableIndices = JSON.parse(attempt.question_set_json || '[]');
  const playableSet = new Set(playableIndices);

  // Fetch ground truth questions from content.db
  const groundTruthQuestions = contentDb.prepare(`
    SELECT question_index, correct_option_id, marks, negative_marks,
           is_qualifying, section_name, subject, subject_source
    FROM questions
    WHERE test_id = ? AND test_version = ?
    ORDER BY question_index ASC
  `).all(attempt.test_id, attempt.test_version);

  // Fetch student saved responses from users.db
  const responses = usersDb.prepare(`
    SELECT question_index, chosen_option, status, time_spent_seconds, visit_count
    FROM attempt_responses
    WHERE attempt_id = ?
  `).all(attemptId);

  const responseMap = new Map();
  for (const r of responses) {
    responseMap.set(r.question_index, r);
  }

  let meritScore = 0;
  let maxMeritMarks = 0;
  let qualifyingScore = 0;
  let maxQualifyingMarks = 0;

  let correctCount = 0;
  let incorrectCount = 0;
  let unattemptedCount = 0;
  let positiveMarks = 0;
  let negativeMarksTotal = 0;

  // Track section-wise scores
  const sectionScores = new Map();

  const updateResponseStmt = usersDb.prepare(`
    UPDATE attempt_responses
    SET is_correct = ?, section_name = ?, subject = ?, topic = ?
    WHERE attempt_id = ? AND question_index = ?
  `);

  const updateAllResponses = usersDb.transaction(() => {
    for (const q of groundTruthQuestions) {
      if (!playableSet.has(q.question_index)) {
        continue; // Skip media_missing questions
      }

      const resp = responseMap.get(q.question_index);
      const chosenOption = resp ? resp.chosen_option : null;

      let isCorrect = null;
      let qScore = 0;

      const secName = q.section_name || 'General';
      if (!sectionScores.has(secName)) {
        sectionScores.set(secName, {
          sectionName: secName,
          correct: 0,
          incorrect: 0,
          unattempted: 0,
          score: 0,
          timeSpent: 0,
          isQualifying: q.is_qualifying ? 1 : 0,
        });
      }
      const secStats = sectionScores.get(secName);
      if (resp && resp.time_spent_seconds) {
        secStats.timeSpent += resp.time_spent_seconds;
      }

      const qMarks = Number(q.marks) || 0;
      const qNegMarks = Math.abs(Number(q.negative_marks) || 0);

      if (q.is_qualifying) {
        maxQualifyingMarks += qMarks;
      } else {
        maxMeritMarks += qMarks;
      }

      if (chosenOption === null || chosenOption === undefined) {
        unattemptedCount++;
        secStats.unattempted++;
      } else if (Number(chosenOption) === Number(q.correct_option_id)) {
        isCorrect = 1;
        correctCount++;
        secStats.correct++;
        positiveMarks += qMarks;
        qScore = qMarks;

        if (q.is_qualifying) {
          qualifyingScore += qMarks;
        } else {
          meritScore += qMarks;
        }
      } else {
        isCorrect = 0;
        incorrectCount++;
        secStats.incorrect++;
        negativeMarksTotal += qNegMarks;
        qScore = -qNegMarks;

        if (q.is_qualifying) {
          qualifyingScore -= qNegMarks;
        } else {
          meritScore -= qNegMarks;
        }
      }

      secStats.score += qScore;

      // Subject & Topic copy rule: Store subject and topic directly in users.db for zero-join analytics
      const effectiveSubject = ['original', 'title'].includes(q.subject_source) ? (q.subject || 'Uncategorized') : 'Uncategorized';
      const effectiveTopic = q.topic || 'General';

      updateResponseStmt.run(isCorrect, secName, effectiveSubject, effectiveTopic, attemptId, q.question_index);
    }
  });

  updateAllResponses();

  // Save section scores
  const insertSecScoreStmt = usersDb.prepare(`
    INSERT INTO attempt_section_scores (
      attempt_id, section_name, correct, incorrect, unattempted, score, time_spent_seconds, is_qualifying
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(attempt_id, section_name) DO UPDATE SET
      correct = excluded.correct,
      incorrect = excluded.incorrect,
      unattempted = excluded.unattempted,
      score = excluded.score,
      time_spent_seconds = excluded.time_spent_seconds,
      is_qualifying = excluded.is_qualifying
  `);

  const saveSections = usersDb.transaction(() => {
    for (const sec of sectionScores.values()) {
      insertSecScoreStmt.run(
        attemptId,
        sec.sectionName,
        sec.correct,
        sec.incorrect,
        sec.unattempted,
        Number(sec.score.toFixed(2)),
        Number(sec.timeSpent.toFixed(1)),
        sec.isQualifying
      );
    }
  });
  saveSections();

  // Total time taken
  const startedAt = new Date(attempt.started_at);
  const timeTakenSeconds = Math.max(0, Math.round((now.getTime() - startedAt.getTime()) / 1000));

  const totalAttempted = correctCount + incorrectCount;
  const accuracyPct = totalAttempted > 0 ? (correctCount / totalAttempted) * 100 : 0;

  // Finalize attempt
  usersDb.prepare(`
    UPDATE attempts
    SET status = ?,
        submitted_at = ?,
        total_score = ?,
        max_possible_score = ?,
        correct_count = ?,
        incorrect_count = ?,
        unattempted_count = ?,
        positive_marks = ?,
        negative_marks_total = ?,
        accuracy_pct = ?,
        time_taken_seconds = ?,
        qualifying_score = ?
    WHERE id = ?
  `).run(
    submittedStatus,
    now.toISOString(),
    Number(meritScore.toFixed(2)),
    Number(maxMeritMarks.toFixed(2)),
    correctCount,
    incorrectCount,
    unattemptedCount,
    Number(positiveMarks.toFixed(2)),
    Number(negativeMarksTotal.toFixed(2)),
    Number(accuracyPct.toFixed(2)),
    timeTakenSeconds,
    Number(qualifyingScore.toFixed(2)),
    attemptId
  );

  return usersDb.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
}

module.exports = { scoreAttempt };
