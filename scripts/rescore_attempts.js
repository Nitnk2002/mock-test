const { usersDb, getContentDb } = require('../server/src/db/connection');

function rescoreAllAttempts() {
  const contentDb = getContentDb();
  if (!contentDb) {
    throw new Error('Content DB unavailable');
  }

  const attempts = usersDb.prepare(`
    SELECT id, user_id, test_id, test_version, started_at, submitted_at,
           status, question_set_json, total_score, positive_marks,
           negative_marks_total, qualifying_score, correct_count, incorrect_count,
           unattempted_count, accuracy_pct, time_taken_seconds
    FROM attempts
    WHERE status IN ('submitted', 'auto_submitted')
    ORDER BY id ASC
  `).all();

  console.log(`Found ${attempts.length} submitted attempts in users.db.`);

  let changedCount = 0;
  const changeReport = [];

  const updateResponseStmt = usersDb.prepare(`
    UPDATE attempt_responses
    SET is_correct = ?, section_name = ?, subject = ?, topic = ?
    WHERE attempt_id = ? AND question_index = ?
  `);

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

  const updateAttemptStmt = usersDb.prepare(`
    UPDATE attempts
    SET total_score = ?,
        max_possible_score = ?,
        correct_count = ?,
        incorrect_count = ?,
        unattempted_count = ?,
        positive_marks = ?,
        negative_marks_total = ?,
        accuracy_pct = ?,
        qualifying_score = ?
    WHERE id = ?
  `);

  const runAll = usersDb.transaction(() => {
    for (const attempt of attempts) {
      const playableIndices = JSON.parse(attempt.question_set_json || '[]');
      const playableSet = new Set(playableIndices);

      const groundTruthQuestions = contentDb.prepare(`
        SELECT question_index, correct_option_id, marks, negative_marks,
               is_qualifying, section_name, subject, subject_source, topic
        FROM questions
        WHERE test_id = ? AND test_version = ?
        ORDER BY question_index ASC
      `).all(attempt.test_id, attempt.test_version);

      const responses = usersDb.prepare(`
        SELECT question_index, chosen_option, status, time_spent_seconds, visit_count
        FROM attempt_responses
        WHERE attempt_id = ?
      `).all(attempt.id);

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

      const sectionScores = new Map();

      for (const q of groundTruthQuestions) {
        if (!playableSet.has(q.question_index)) continue;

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

        const effectiveSubject = ['original', 'title'].includes(q.subject_source) ? (q.subject || 'Uncategorized') : 'Uncategorized';
        const effectiveTopic = q.topic || 'General';

        updateResponseStmt.run(isCorrect, secName, effectiveSubject, effectiveTopic, attempt.id, q.question_index);
      }

      for (const sec of sectionScores.values()) {
        insertSecScoreStmt.run(
          attempt.id,
          sec.sectionName,
          sec.correct,
          sec.incorrect,
          sec.unattempted,
          Number(sec.score.toFixed(2)),
          Number(sec.timeSpent.toFixed(1)),
          sec.isQualifying
        );
      }

      const totalAttempted = correctCount + incorrectCount;
      const accuracyPct = totalAttempted > 0 ? (correctCount / totalAttempted) * 100 : 0;

      const finalMeritScore = Number(meritScore.toFixed(2));
      const finalMaxMarks = Number(maxMeritMarks.toFixed(2));
      const finalPosMarks = Number(positiveMarks.toFixed(2));
      const finalNegMarks = Number(negativeMarksTotal.toFixed(2));
      const finalAccuracy = Number(accuracyPct.toFixed(2));
      const finalQualScore = Number(qualifyingScore.toFixed(2));

      const oldScore = attempt.total_score;
      const oldQualScore = attempt.qualifying_score;
      const oldNegMarks = attempt.negative_marks_total;

      const hasChanged = (oldScore !== finalMeritScore) ||
                         (oldQualScore !== finalQualScore) ||
                         (oldNegMarks !== finalNegMarks);

      if (hasChanged) {
        changedCount++;
        changeReport.push({
          attemptId: attempt.id,
          testId: attempt.test_id,
          oldTotalScore: oldScore,
          newTotalScore: finalMeritScore,
          oldNegMarks: oldNegMarks,
          newNegMarks: finalNegMarks,
          oldQualifyingScore: oldQualScore,
          newQualifyingScore: finalQualScore,
        });
      }

      updateAttemptStmt.run(
        finalMeritScore,
        finalMaxMarks,
        correctCount,
        incorrectCount,
        unattemptedCount,
        finalPosMarks,
        finalNegMarks,
        finalAccuracy,
        finalQualScore,
        attempt.id
      );
    }
  });

  runAll();

  console.log(`\nRescoring complete.`);
  console.log(`Total attempts analyzed: ${attempts.length}`);
  console.log(`Attempts with score/penalty changes: ${changedCount}`);
  if (changeReport.length > 0) {
    console.log(`\nSample of changed attempts:`);
    console.table(changeReport.slice(0, 10));
  }

  return { total: attempts.length, changed: changedCount, changes: changeReport };
}

if (require.main === module) {
  rescoreAllAttempts();
}

module.exports = { rescoreAllAttempts };
