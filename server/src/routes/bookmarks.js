const express = require('express');
const { usersDb, getContentDb } = require('../db/connection');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

/**
 * GET /api/bookmarks/questions
 * List all bookmarked questions for the logged-in candidate
 */
router.get('/questions', (req, res) => {
  const contentDb = getContentDb();
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const totalRow = usersDb.prepare(`
    SELECT COUNT(*) as count FROM question_bookmarks WHERE user_id = ?
  `).get(req.user.id);
  const total = totalRow ? totalRow.count : 0;

  const bookmarkRows = usersDb.prepare(`
    SELECT test_id, question_index, created_at
    FROM question_bookmarks
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).all(req.user.id, limit, offset);

  if (bookmarkRows.length === 0 || !contentDb) {
    return res.json({
      bookmarks: [],
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  }

  const items = [];
  const testInfoStmt = contentDb.prepare(`
    SELECT title, category, test_type, exam FROM tests WHERE id = ?
  `);

  const questionStmt = contentDb.prepare(`
    SELECT question_index, section_name, marks, negative_marks,
           question_en, question_hi, options_json, correct_option_id,
           solution_html, subject, topic
    FROM questions
    WHERE test_id = ? AND question_index = ?
  `);

  for (const b of bookmarkRows) {
    const testInfo = testInfoStmt.get(b.test_id);
    const q = questionStmt.get(b.test_id, b.question_index);
    if (!q) continue;

    let parsedOptions = [];
    try {
      parsedOptions = JSON.parse(q.options_json || '[]');
    } catch {}

    items.push({
      testId: b.test_id,
      testTitle: testInfo ? testInfo.title : b.test_id,
      category: testInfo ? testInfo.category : 'General',
      exam: testInfo ? testInfo.exam : null,
      questionIndex: q.question_index,
      sectionName: q.section_name || 'General',
      marks: Number(q.marks) || 0,
      negativeMarks: Number(q.negative_marks) || 0,
      questionEn: q.question_en || '',
      questionHi: q.question_hi || '',
      options: parsedOptions.map((opt) => ({
        id: opt.id,
        textEn: opt.text_en || opt.text || '',
        textHi: opt.text_hi || '',
      })),
      correctOptionId: q.correct_option_id !== null ? Number(q.correct_option_id) : null,
      solutionHtml: q.solution_html || '',
      subject: q.subject,
      topic: q.topic,
      bookmarkedAt: b.created_at,
    });
  }

  res.json({
    bookmarks: items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

/**
 * POST /api/bookmarks/questions
 * Toggle or create a bookmark for a question
 */
router.post('/questions', (req, res) => {
  const { testId, questionIndex } = req.body;
  if (!testId || !questionIndex) {
    return res.status(400).json({ error: 'testId and questionIndex are required' });
  }

  const qIdx = Number(questionIndex);
  const existing = usersDb.prepare(`
    SELECT 1 FROM question_bookmarks
    WHERE user_id = ? AND test_id = ? AND question_index = ?
  `).get(req.user.id, testId, qIdx);

  if (existing) {
    // Toggle off
    usersDb.prepare(`
      DELETE FROM question_bookmarks
      WHERE user_id = ? AND test_id = ? AND question_index = ?
    `).run(req.user.id, testId, qIdx);

    return res.json({ bookmarked: false });
  } else {
    // Add bookmark
    const nowIso = new Date().toISOString();
    usersDb.prepare(`
      INSERT INTO question_bookmarks (user_id, test_id, question_index, created_at)
      VALUES (?, ?, ?, ?)
    `).run(req.user.id, testId, qIdx, nowIso);

    return res.json({ bookmarked: true });
  }
});

/**
 * DELETE /api/bookmarks/questions/:testId/:questionIndex
 * Explicitly delete a bookmark
 */
router.delete('/questions/:testId/:questionIndex', (req, res) => {
  const { testId, questionIndex } = req.params;
  const qIdx = Number(questionIndex);

  usersDb.prepare(`
    DELETE FROM question_bookmarks
    WHERE user_id = ? AND test_id = ? AND question_index = ?
  `).run(req.user.id, testId, qIdx);

  res.json({ success: true, bookmarked: false });
});

module.exports = router;
