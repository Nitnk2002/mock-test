const express = require('express');
const { usersDb, getContentDb } = require('../db/connection');
const { requireAuth } = require('../middleware/auth');
const { getISTDateString, computeStreaks, computePercentile } = require('../services/analytics');

const router = express.Router();
router.use(requireAuth);

// Simple in-memory cache for fast sub-50ms analytics responses
const cache = new Map();
function getCached(key, ttlMs, computeFn) {
  if (process.env.NODE_ENV === 'test') {
    return computeFn();
  }
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }
  const data = computeFn();
  cache.set(key, { data, expiresAt: now + ttlMs });
  return data;
}

/**
 * GET /api/analytics/me
 * Student personal analytics dashboard
 */
router.get('/me', (req, res) => {
  const userId = req.user.id;
  const contentDb = getContentDb();

  const data = getCached(`analytics_me_${userId}`, 10000, () => {
    // 1. Fetch user submitted/auto_submitted attempts
    const attempts = usersDb.prepare(`
      SELECT id, test_id, started_at, submitted_at, total_score, max_possible_score,
             correct_count, incorrect_count, unattempted_count,
             positive_marks, negative_marks_total, accuracy_pct, time_taken_seconds
      FROM attempts
      WHERE user_id = ? AND status IN ('submitted', 'auto_submitted')
      ORDER BY submitted_at ASC
    `).all(userId);

    const testsCompleted = attempts.length;
    let totalTimePracticedSeconds = 0;
    for (const a of attempts) {
      totalTimePracticedSeconds += (a.time_taken_seconds || 0);
    }

    const { currentStreak, bestStreak, activeDaysCount } = computeStreaks(attempts);

    // 2. Weekly Activity (last 7 IST days)
    const weeklyActivity = [];
    const now = Date.now();
    for (let i = 6; i >= 0; i--) {
      const dayDate = new Date(now - i * 24 * 60 * 60 * 1000);
      const istStr = getISTDateString(dayDate);
      const dayName = dayDate.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' });

      const dayAttempts = attempts.filter((a) => getISTDateString(a.submitted_at || a.started_at) === istStr);
      let dayTime = 0;
      for (const da of dayAttempts) dayTime += (da.time_taken_seconds || 0);

      weeklyActivity.push({
        date: istStr,
        day: dayName,
        testsCount: dayAttempts.length,
        timeMinutes: Math.round(dayTime / 60),
      });
    }

    // 3. Trends (score % and accuracy over time)
    const testTitleMap = new Map();
    if (contentDb && attempts.length > 0) {
      const testIds = Array.from(new Set(attempts.map((a) => a.test_id)));
      const placeholders = testIds.map(() => '?').join(',');
      const rows = contentDb.prepare(`SELECT id, title FROM tests WHERE id IN (${placeholders})`).all(...testIds);
      for (const r of rows) testTitleMap.set(r.id, r.title);
    }

    const scoreTrend = attempts.map((a) => {
      const pct = a.max_possible_score > 0 ? Number(((a.total_score / a.max_possible_score) * 100).toFixed(1)) : 0;
      return {
        attemptId: a.id,
        testId: a.test_id,
        testTitle: testTitleMap.get(a.test_id) || a.test_id,
        date: getISTDateString(a.submitted_at || a.started_at),
        score: a.total_score,
        maxMarks: a.max_possible_score,
        percentage: pct,
        accuracy: a.accuracy_pct || 0,
      };
    });

    const hasEnoughTrendData = attempts.length >= 3;

    // 4. Subject, Section & Topic Analytics (Zero cross-db reads: read directly from attempt_responses in users.db)
    const responseStats = usersDb.prepare(`
      SELECT ar.section_name,
             COALESCE(ar.subject, 'Uncategorized') as subject,
             COALESCE(ar.topic, 'General') as topic,
             COUNT(*) as total_questions,
             SUM(CASE WHEN ar.is_correct = 1 THEN 1 ELSE 0 END) as correct,
             SUM(CASE WHEN ar.is_correct = 0 THEN 1 ELSE 0 END) as incorrect,
             SUM(CASE WHEN ar.chosen_option IS NULL THEN 1 ELSE 0 END) as unattempted,
             SUM(ar.time_spent_seconds) as total_time
      FROM attempt_responses ar
      JOIN attempts a ON ar.attempt_id = a.id
      WHERE a.user_id = ? AND a.status IN ('submitted', 'auto_submitted')
      GROUP BY ar.section_name, subject, topic
    `).all(userId);

    // Aggregate by Subject
    const subjectMap = new Map();
    // Aggregate by Topic
    const topicMap = new Map();

    for (const r of responseStats) {
      // Subject
      const subj = r.subject || 'Uncategorized';
      if (!subjectMap.has(subj)) {
        subjectMap.set(subj, { subject: subj, totalQuestions: 0, attempted: 0, correct: 0, incorrect: 0, totalTime: 0 });
      }
      const sEntry = subjectMap.get(subj);
      sEntry.totalQuestions += r.total_questions;
      sEntry.attempted += (r.correct + r.incorrect);
      sEntry.correct += r.correct;
      sEntry.incorrect += r.incorrect;
      sEntry.totalTime += (r.total_time || 0);

      // Topic
      const top = r.topic || 'General';
      if (!topicMap.has(top)) {
        topicMap.set(top, { topic: top, subject: subj, totalQuestions: 0, attempted: 0, correct: 0, incorrect: 0, unattempted: 0, totalTime: 0 });
      }
      const tEntry = topicMap.get(top);
      tEntry.totalQuestions += r.total_questions;
      tEntry.attempted += (r.correct + r.incorrect);
      tEntry.correct += r.correct;
      tEntry.incorrect += r.incorrect;
      tEntry.unattempted += r.unattempted;
      tEntry.totalTime += (r.total_time || 0);
    }

    const subjects = Array.from(subjectMap.values()).map((s) => {
      const accuracy = s.attempted > 0 ? Number(((s.correct / s.attempted) * 100).toFixed(1)) : 0;
      const attemptRate = s.totalQuestions > 0 ? Number(((s.attempted / s.totalQuestions) * 100).toFixed(1)) : 0;
      const avgTimePerQuestion = s.totalQuestions > 0 ? Number((s.totalTime / s.totalQuestions).toFixed(1)) : 0;
      return {
        ...s,
        accuracy,
        attemptRate,
        avgTimePerQuestion,
        hasEnoughData: s.totalQuestions >= 5,
      };
    });

    const topics = Array.from(topicMap.values()).map((t) => {
      const accuracy = t.attempted > 0 ? Number(((t.correct / t.attempted) * 100).toFixed(1)) : 0;
      const skipRate = t.totalQuestions > 0 ? Number(((t.unattempted / t.totalQuestions) * 100).toFixed(1)) : 0;
      const avgTimePerQuestion = t.totalQuestions > 0 ? Number((t.totalTime / t.totalQuestions).toFixed(1)) : 0;
      return {
        ...t,
        accuracy,
        skipRate,
        avgTimePerQuestion,
        hasEnoughData: t.totalQuestions >= 5,
      };
    });

    // Best & Worst Topics (require >= 5 questions for statistical significance)
    const qualifiedTopics = topics.filter((t) => t.hasEnoughData);
    qualifiedTopics.sort((a, b) => b.accuracy - a.accuracy);
    const bestTopic = qualifiedTopics.length > 0 ? qualifiedTopics[0] : null;
    const worstTopic = qualifiedTopics.length > 1 ? qualifiedTopics[qualifiedTopics.length - 1] : null;

    qualifiedTopics.sort((a, b) => b.skipRate - a.skipRate);
    const mostSkippedTopic = qualifiedTopics.length > 0 && qualifiedTopics[0].skipRate > 0 ? qualifiedTopics[0] : null;

    // 5. Improvement on Re-attempted Tests (First vs Latest)
    const testAttemptMap = new Map();
    for (const a of attempts) {
      if (!testAttemptMap.has(a.test_id)) testAttemptMap.set(a.test_id, []);
      testAttemptMap.get(a.test_id).push(a);
    }

    const improvements = [];
    for (const [tId, attList] of testAttemptMap.entries()) {
      if (attList.length > 1) {
        const first = attList[0];
        const latest = attList[attList.length - 1];
        const firstPct = first.max_possible_score > 0 ? Number(((first.total_score / first.max_possible_score) * 100).toFixed(1)) : 0;
        const latestPct = latest.max_possible_score > 0 ? Number(((latest.total_score / latest.max_possible_score) * 100).toFixed(1)) : 0;
        improvements.push({
          testId: tId,
          testTitle: testTitleMap.get(tId) || tId,
          firstScore: first.total_score,
          firstPct,
          firstDate: getISTDateString(first.submitted_at || first.started_at),
          latestScore: latest.total_score,
          latestPct,
          latestDate: getISTDateString(latest.submitted_at || latest.started_at),
          deltaPct: Number((latestPct - firstPct).toFixed(1)),
          attemptsCount: attList.length,
        });
      }
    }

    return {
      summary: {
        testsCompleted,
        totalTimePracticedSeconds,
        currentStreak,
        bestStreak,
        activeDaysCount,
      },
      weeklyActivity,
      scoreTrend,
      hasEnoughTrendData,
      subjects,
      topicsSummary: {
        bestTopic,
        worstTopic,
        mostSkippedTopic,
      },
      improvements,
    };
  });

  res.json(data);
});

/**
 * GET /api/analytics/leaderboard
 * Overall group leaderboard
 * Minimum qualification: 3 tests (default, configurable via ?min_tests=N)
 * Uses each user's BEST attempt per test.
 */
router.get('/leaderboard', (req, res) => {
  const minTests = Math.max(1, parseInt(req.query.min_tests, 10) || 3);

  const leaderboard = getCached(`leaderboard_overall_${minTests}`, 15000, () => {
    // 1. Group by (user_id, test_id) picking user's single best score (tie break: lower time, earlier date)
    const userBestPerTest = usersDb.prepare(`
      WITH ranked_attempts AS (
        SELECT user_id, test_id, total_score, max_possible_score, accuracy_pct, time_taken_seconds,
               ROW_NUMBER() OVER (
                 PARTITION BY user_id, test_id
                 ORDER BY total_score DESC, time_taken_seconds ASC, submitted_at ASC
               ) as rn
        FROM attempts
        WHERE status IN ('submitted', 'auto_submitted')
      )
      SELECT user_id, test_id, total_score, max_possible_score, accuracy_pct, time_taken_seconds
      FROM ranked_attempts
      WHERE rn = 1
    `).all();

    // Group by user_id
    const userMap = new Map();
    for (const row of userBestPerTest) {
      if (!userMap.has(row.user_id)) {
        userMap.set(row.user_id, {
          userId: row.user_id,
          testsCompleted: 0,
          totalScore: 0,
          totalMaxMarks: 0,
          totalAccuracy: 0,
          totalTimeSeconds: 0,
        });
      }
      const u = userMap.get(row.user_id);
      u.testsCompleted++;
      u.totalScore += row.total_score;
      u.totalMaxMarks += row.max_possible_score;
      u.totalAccuracy += (row.accuracy_pct || 0);
      u.totalTimeSeconds += (row.time_taken_seconds || 0);
    }

    // Get display names (NEVER email, username, or passwords)
    const userIds = Array.from(userMap.keys());
    if (userIds.length === 0) return [];

    const placeholders = userIds.map(() => '?').join(',');
    const userProfiles = usersDb.prepare(`
      SELECT id, display_name FROM users WHERE id IN (${placeholders})
    `).all(...userIds);
    const profileMap = new Map(userProfiles.map((p) => [p.id, p.display_name]));

    const candidateList = [];
    for (const u of userMap.values()) {
      if (u.testsCompleted < minTests) continue; // Minimum tests requirement

      const avgPercentage = u.totalMaxMarks > 0 ? Number(((u.totalScore / u.totalMaxMarks) * 100).toFixed(2)) : 0;
      const avgAccuracy = u.testsCompleted > 0 ? Number((u.totalAccuracy / u.testsCompleted).toFixed(1)) : 0;

      candidateList.push({
        displayName: profileMap.get(u.userId) || `Candidate ${candidateList.length + 1}`,
        testsCompleted: u.testsCompleted,
        avgPercentage,
        avgAccuracy,
        totalScore: Number(u.totalScore.toFixed(2)),
        totalTimeSeconds: u.totalTimeSeconds,
        isMe: u.userId === req.user.id,
      });
    }

    // Sort by avgPercentage DESC, then totalTimeSeconds ASC
    candidateList.sort((a, b) => {
      if (b.avgPercentage !== a.avgPercentage) return b.avgPercentage - a.avgPercentage;
      return a.totalTimeSeconds - b.totalTimeSeconds;
    });

    // Assign rank with tie sharing
    let currentRank = 1;
    for (let i = 0; i < candidateList.length; i++) {
      if (i > 0) {
        const prev = candidateList[i - 1];
        const curr = candidateList[i];
        if (curr.avgPercentage === prev.avgPercentage && curr.totalTimeSeconds === prev.totalTimeSeconds) {
          curr.rank = prev.rank; // Share rank
        } else {
          curr.rank = i + 1;
        }
      } else {
        candidateList[i].rank = 1;
      }
    }

    return candidateList;
  });

  res.json({ minTests, leaderboard });
});

/**
 * GET /api/analytics/leaderboard/:testId
 * Per-mock leaderboard for a specific test
 */
router.get('/leaderboard/:testId', (req, res) => {
  const testId = req.params.testId;

  const list = getCached(`leaderboard_mock_${testId}`, 15000, () => {
    const rows = usersDb.prepare(`
      WITH ranked_test_attempts AS (
        SELECT a.user_id, u.display_name, a.total_score, a.max_possible_score,
               a.accuracy_pct, a.time_taken_seconds, a.submitted_at,
               ROW_NUMBER() OVER (
                 PARTITION BY a.user_id
                 ORDER BY a.total_score DESC, a.time_taken_seconds ASC, a.submitted_at ASC
               ) as rn
        FROM attempts a
        JOIN users u ON a.user_id = u.id
        WHERE a.test_id = ? AND a.status IN ('submitted', 'auto_submitted')
      )
      SELECT user_id, display_name, total_score, max_possible_score,
             accuracy_pct, time_taken_seconds, submitted_at
      FROM ranked_test_attempts
      WHERE rn = 1
      ORDER BY total_score DESC, time_taken_seconds ASC
    `).all(testId);

    // Assign shared ranks
    for (let i = 0; i < rows.length; i++) {
      const curr = rows[i];
      if (i > 0) {
        const prev = rows[i - 1];
        if (curr.total_score === prev.total_score && curr.time_taken_seconds === prev.time_taken_seconds) {
          curr.rank = prev.rank;
        } else {
          curr.rank = i + 1;
        }
      } else {
        curr.rank = 1;
      }
      curr.percentage = curr.max_possible_score > 0 ? Number(((curr.total_score / curr.max_possible_score) * 100).toFixed(1)) : 0;
    }

    // Strip private internal user_ids
    return rows.map((r) => ({
      rank: r.rank,
      displayName: r.display_name,
      total_score: r.total_score,
      max_possible_score: r.max_possible_score,
      percentage: r.percentage,
      accuracy_pct: r.accuracy_pct,
      time_taken_seconds: r.time_taken_seconds,
      isMe: r.user_id === req.user.id,
    }));
  });

  res.json({ testId, leaderboard: list });
});

/**
 * GET /api/analytics/me-vs-group
 * Comparison of candidate against group benchmarks
 */
router.get('/me-vs-group', (req, res) => {
  const userId = req.user.id;

  const data = getCached(`me_vs_group_${userId}`, 15000, () => {
    // 1. Group overall score benchmark across each user's best attempts
    const userBests = usersDb.prepare(`
      WITH ranked_best AS (
        SELECT user_id, test_id, total_score, max_possible_score,
               ROW_NUMBER() OVER (
                 PARTITION BY user_id, test_id
                 ORDER BY total_score DESC, time_taken_seconds ASC
               ) as rn
        FROM attempts
        WHERE status IN ('submitted', 'auto_submitted')
      )
      SELECT user_id,
             AVG((total_score / max_possible_score) * 100) as avg_pct
      FROM ranked_best
      WHERE rn = 1
      GROUP BY user_id
    `).all();

    const allPcts = userBests.map((u) => Number((u.avg_pct || 0).toFixed(1)));
    const myProfile = userBests.find((u) => u.user_id === userId);
    const myAvgPct = myProfile ? Number((myProfile.avg_pct || 0).toFixed(1)) : 0;

    let groupAvgPct = 0;
    let groupTopperPct = 0;
    if (allPcts.length > 0) {
      groupAvgPct = Number((allPcts.reduce((a, b) => a + b, 0) / allPcts.length).toFixed(1));
      groupTopperPct = Math.max(...allPcts);
    }

    const percentileRank = computePercentile(allPcts, myAvgPct);

    // 2. Per-Subject Accuracy Comparison: Me vs Group
    const groupSubjectStats = usersDb.prepare(`
      SELECT COALESCE(ar.subject, 'Uncategorized') as subject,
             SUM(CASE WHEN ar.is_correct = 1 THEN 1 ELSE 0 END) as correct,
             COUNT(*) as attempted
      FROM attempt_responses ar
      JOIN attempts a ON ar.attempt_id = a.id
      WHERE a.status IN ('submitted', 'auto_submitted') AND ar.chosen_option IS NOT NULL
      GROUP BY subject
    `).all();

    const mySubjectStats = usersDb.prepare(`
      SELECT COALESCE(ar.subject, 'Uncategorized') as subject,
             SUM(CASE WHEN ar.is_correct = 1 THEN 1 ELSE 0 END) as correct,
             COUNT(*) as attempted
      FROM attempt_responses ar
      JOIN attempts a ON ar.attempt_id = a.id
      WHERE a.user_id = ? AND a.status IN ('submitted', 'auto_submitted') AND ar.chosen_option IS NOT NULL
      GROUP BY subject
    `).all(userId);

    const mySubjMap = new Map(mySubjectStats.map((s) => [s.subject, s]));

    const subjectComparison = groupSubjectStats.map((g) => {
      const mySubj = mySubjMap.get(g.subject);
      const groupAccuracy = g.attempted > 0 ? Number(((g.correct / g.attempted) * 100).toFixed(1)) : 0;
      const myAccuracy = mySubj && mySubj.attempted > 0 ? Number(((mySubj.correct / mySubj.attempted) * 100).toFixed(1)) : null;

      return {
        subject: g.subject,
        myAccuracy,
        groupAccuracy,
        myAttempted: mySubj ? mySubj.attempted : 0,
        groupAttempted: g.attempted,
      };
    });

    return {
      myAvgPct,
      groupAvgPct,
      groupTopperPct,
      percentileRank,
      totalCandidates: allPcts.length,
      subjectComparison,
    };
  });

  res.json(data);
});

module.exports = router;
