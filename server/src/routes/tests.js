const express = require('express');
const { getContentDb, usersDb } = require('../db/connection');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// Require login for accessing mock tests
router.use(requireAuth);

/**
 * Helper to fetch all test overrides from users.db (is_hidden, custom duration, custom title)
 */
function getTestOverridesMap() {
  const rows = usersDb.prepare('SELECT test_id, is_hidden, duration_seconds, custom_title, timing_mode FROM test_overrides').all();
  const map = new Map();
  for (const r of rows) {
    map.set(r.test_id, r);
  }
  return map;
}

/**
 * GET /api/tests/categories
 * Returns high-level category cards with user progress aggregation
 */
router.get('/categories', (req, res) => {
  const contentDb = getContentDb();
  if (!contentDb) {
    return res.status(503).json({ error: 'Content database unavailable' });
  }

  const userAttemptsMap = getUserAttemptsMap(req.user.id);
  const attemptedIds = Array.from(userAttemptsMap.keys());

  // Distinct visible categories with test counts
  const rows = contentDb.prepare(`
    SELECT category, COUNT(*) as total_tests
    FROM tests
    WHERE is_current = 1 AND is_hidden = 0
    GROUP BY category
    ORDER BY total_tests DESC
  `).all();

  const CATEGORY_META = {
    'SSC CGL': { icon: 'fa-graduation-cap', description: 'Tier 1 & Tier 2 Full Mocks, Sectionals & PYPs', order: 1 },
    'Subject Practice': { icon: 'fa-book-open', description: 'Topic-wise drills across Math, Reasoning, English & GK', order: 2 },
    'Current Affairs': { icon: 'fa-newspaper', description: 'Monthly & weekly news digests with practice tests', order: 3 },
    'SSC Stenographer': { icon: 'fa-keyboard', description: 'Grade C & D mock exams & previous papers', order: 4 },
    'Other Exams': { icon: 'fa-award', description: 'Miscellaneous government recruitment drills', order: 5 },
    'RBE': { icon: 'fa-layer-group', description: 'RBE Full Length Mocks, Sectional Tests & Topic Drills', order: 6 },
  };

  // Attempted tests per category for current user
  let attemptedByCat = new Map();
  if (attemptedIds.length > 0) {
    const placeholders = attemptedIds.map(() => '?').join(',');
    const userAttemptsPerCat = contentDb.prepare(`
      SELECT category, COUNT(DISTINCT id) as attempted_count
      FROM tests
      WHERE id IN (${placeholders})
        AND is_current = 1 AND is_hidden = 0
      GROUP BY category
    `).all(...attemptedIds);
    attemptedByCat = new Map(userAttemptsPerCat.map((r) => [r.category, r.attempted_count]));
  }

  const categories = rows.map((r) => {
    const meta = CATEGORY_META[r.category] || { icon: 'fa-folder', description: 'Comprehensive practice tests', order: 99 };
    const attempted = attemptedByCat.get(r.category) || 0;
    return {
      name: r.category,
      icon: meta.icon,
      description: meta.description,
      totalTests: r.total_tests,
      attemptedCount: attempted,
      progressPct: r.total_tests > 0 ? Math.round((attempted / r.total_tests) * 100) : 0,
      order: meta.order,
    };
  }).sort((a, b) => a.order - b.order);

  res.json({ categories });
});

/**
 * GET /api/tests/category-structure
 * Fast server-side aggregation for category pages (types, subjects, topics)
 */
router.get('/category-structure', (req, res) => {
  const contentDb = getContentDb();
  if (!contentDb) {
    return res.status(503).json({ error: 'Content database unavailable' });
  }

  const { category } = req.query;
  if (!category || typeof category !== 'string' || !category.trim()) {
    return res.status(400).json({ error: 'Category is required' });
  }

  const userAttemptsMap = getUserAttemptsMap(req.user.id);
  const attemptedIds = Array.from(userAttemptsMap.keys());

  const typeRows = contentDb.prepare(`
    SELECT test_type, COUNT(*) as total_tests
    FROM tests
    WHERE category = ? AND is_current = 1 AND is_hidden = 0
    GROUP BY test_type
    ORDER BY total_tests DESC
  `).all(category);

  const TYPE_LABELS = {
    full: 'Full Mocks',
    previous_year: 'Previous Year Papers',
    subject: 'Sectional Tests',
    sectional: 'Sectional Tests',
    topic: 'Topic Tests',
    current_affairs: 'Current Affairs',
  };

  let attemptedByType = new Map();
  if (attemptedIds.length > 0) {
    const placeholders = attemptedIds.map(() => '?').join(',');
    const attemptedByTypeRows = contentDb.prepare(`
      SELECT test_type, COUNT(DISTINCT id) as attempted_count
      FROM tests
      WHERE category = ? AND id IN (${placeholders})
        AND is_current = 1 AND is_hidden = 0
      GROUP BY test_type
    `).all(category, ...attemptedIds);
    attemptedByType = new Map(attemptedByTypeRows.map((r) => [r.test_type, r.attempted_count]));
  }

  const types = typeRows.map((tr) => ({
    type: tr.test_type,
    label: TYPE_LABELS[tr.test_type] || tr.test_type,
    totalTests: tr.total_tests,
    attemptedCount: attemptedByType.get(tr.test_type) || 0,
  }));

  // If Subject Practice or RBE, also provide subject breakdown
  let subjects = [];
  if (category === 'Subject Practice' || category === 'RBE') {
    const subjRows = contentDb.prepare(`
      SELECT subject, COUNT(*) as total_tests
      FROM tests
      WHERE category = ? AND is_current = 1 AND is_hidden = 0 AND subject IS NOT NULL
      GROUP BY subject
      ORDER BY total_tests DESC
    `).all(category);

    let subjAttMap = new Map();
    if (attemptedIds.length > 0) {
      const placeholders = attemptedIds.map(() => '?').join(',');
      const subjAttempted = contentDb.prepare(`
        SELECT subject, COUNT(DISTINCT id) as attempted_count
        FROM tests
        WHERE category = ? AND id IN (${placeholders})
          AND is_current = 1 AND is_hidden = 0
        GROUP BY subject
      `).all(category, ...attemptedIds);
      subjAttMap = new Map(subjAttempted.map((r) => [r.subject, r.attempted_count]));
    }

    subjects = subjRows.map((sr) => ({
      name: sr.subject,
      totalTests: sr.total_tests,
      attemptedCount: subjAttMap.get(sr.subject) || 0,
    }));
  }

  res.json({
    category,
    types,
    subjects,
  });
});

/**
 * Helper to get user's attempt history by test_id
 */
function getUserAttemptsMap(userId) {
  const rows = usersDb.prepare(`
    SELECT test_id,
           MAX(total_score) as best_score,
           MAX(max_possible_score) as max_possible_score,
           COUNT(*) as attempt_count,
           MAX(submitted_at) as last_attempted_at
    FROM attempts
    WHERE user_id = ? AND status IN ('submitted', 'auto_submitted')
    GROUP BY test_id
  `).all(userId);

  const map = new Map();
  for (const r of rows) {
    map.set(r.test_id, r);
  }
  return map;
}

/**
 * GET /api/tests
 * Paginated, filtered list of mock test metadata
 */
router.get('/', (req, res) => {
  const startTime = process.hrtime.bigint();
  const contentDb = getContentDb();
  if (!contentDb) {
    return res.status(503).json({ error: 'Content database unavailable' });
  }

  const {
    page = 1,
    limit = 24,
    category,
    test_type,
    type, // alias for test_type
    language,
    subject,
    search,
    attempted, // 'all' | 'true' | 'false' (not attempted yet)
    hidden,    // 'false' (default) | 'true' | 'all' (admin only)
    sort = 'newest',
  } = req.query;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(limit, 10) || 24));
  const offset = (pageNum - 1) * pageSize;

  const overridesMap = getTestOverridesMap();
  const userAttemptsMap = getUserAttemptsMap(req.user.id);
  const isAdmin = req.user.role === 'admin';

  // Build WHERE conditions
  const conditions = ['is_current = 1'];
  const params = [];

  // Filter: Category
  if (category && typeof category === 'string' && category.trim()) {
    conditions.push('category = ?');
    params.push(category.trim());
  }

  // Filter: Test Type
  const targetType = (test_type || type || '').trim();
  if (targetType) {
    conditions.push('test_type = ?');
    params.push(targetType);
  }

  // Filter: Subject
  if (subject && typeof subject === 'string' && subject.trim()) {
    conditions.push('subject = ?');
    params.push(subject.trim());
  }

  // Filter: Language
  if (language && typeof language === 'string' && language.trim()) {
    const lang = language.trim().toLowerCase();
    if (lang === 'bilingual') {
      conditions.push("(languages LIKE '%en%' AND languages LIKE '%hi%')");
    } else {
      conditions.push('(language = ? OR languages LIKE ?)');
      params.push(lang, `%${lang}%`);
    }
  }

  // Filter: Search across id, title, exam, topic, original_title, display_title
  if (search && typeof search === 'string' && search.trim()) {
    const s = `%${search.trim()}%`;
    conditions.push('(id LIKE ? OR title LIKE ? OR exam LIKE ? OR topic LIKE ? OR original_title LIKE ? OR display_title LIKE ?)');
    params.push(s, s, s, s, s, s);
  }

  // Filter: Attempted ("not attempted yet")
  if (attempted === 'false') {
    // Only tests user has NOT attempted
    const attemptedIds = Array.from(userAttemptsMap.keys());
    if (attemptedIds.length > 0) {
      // Use parameterized NOT IN
      const placeholders = attemptedIds.map(() => '?').join(',');
      conditions.push(`id NOT IN (${placeholders})`);
      params.push(...attemptedIds);
    }
  } else if (attempted === 'true') {
    // Only tests user HAS attempted
    const attemptedIds = Array.from(userAttemptsMap.keys());
    if (attemptedIds.length === 0) {
      return res.json({
        tests: [],
        pagination: { page: pageNum, limit: pageSize, total: 0, totalPages: 0 },
        queryTimeMs: 0.1,
      });
    }
    const placeholders = attemptedIds.map(() => '?').join(',');
    conditions.push(`id IN (${placeholders})`);
    params.push(...attemptedIds);
  }

  // Handle Hidden Tests (Admins see all with toggle; students NEVER see hidden tests)
  // Check override unhides / hides
  const unhiddenByAdmin = [];
  const hiddenByAdmin = [];
  for (const [tId, ov] of overridesMap.entries()) {
    if (ov.is_hidden === 0) unhiddenByAdmin.push(tId);
    if (ov.is_hidden === 1) hiddenByAdmin.push(tId);
  }

  if (hidden === 'true' && !isAdmin) {
    // Non-admins have zero hidden tests accessible
    conditions.push('1 = 0');
  } else if (!isAdmin || hidden === 'false' || !hidden) {
    // Standard student view: is_hidden = 0 in content.db EXCEPT those hidden by override,
    // PLUS any unhidden by override
    let hiddenClause = 'is_hidden = 0';
    if (hiddenByAdmin.length > 0) {
      hiddenClause += ` AND id NOT IN (${hiddenByAdmin.map(() => '?').join(',')})`;
      params.push(...hiddenByAdmin);
    }
    if (unhiddenByAdmin.length > 0) {
      hiddenClause = `(${hiddenClause} OR id IN (${unhiddenByAdmin.map(() => '?').join(',')}))`;
      params.push(...unhiddenByAdmin);
    }
    conditions.push(hiddenClause);
  } else if (isAdmin && hidden === 'true') {
    // Admin specifically requesting hidden tests
    let hiddenClause = 'is_hidden = 1';
    if (unhiddenByAdmin.length > 0) {
      hiddenClause += ` AND id NOT IN (${unhiddenByAdmin.map(() => '?').join(',')})`;
      params.push(...unhiddenByAdmin);
    }
    if (hiddenByAdmin.length > 0) {
      hiddenClause = `(${hiddenClause} OR id IN (${hiddenByAdmin.map(() => '?').join(',')}))`;
      params.push(...hiddenByAdmin);
    }
    conditions.push(hiddenClause);
  }
  // If isAdmin && hidden === 'all', no hidden filter applied (all shown)

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  // Count total matching tests for pagination
  const countStmt = contentDb.prepare(`SELECT COUNT(*) as count FROM tests ${whereSql}`);
  const total = countStmt.get(...params).count;

  // Sorting
  let orderSql = 'ORDER BY display_number ASC, id ASC';
  if (sort === 'title') {
    orderSql = 'ORDER BY title ASC';
  } else if (sort === 'newest') {
    orderSql = 'ORDER BY created_at DESC, id DESC';
  } else if (sort === 'most_questions') {
    orderSql = 'ORDER BY playable_questions DESC, id DESC';
  }

  // Fetch paginated slice (NO questions table loaded!)
  const selectSql = `
    SELECT id, version, title, category, test_type, subject, topic, exam, tier,
           series, mock_number, language, languages, template_cluster,
           total_questions, playable_questions, playable_marks, total_marks,
           is_hidden, marks_per_question, negative_marks_per_question,
           duration_seconds, original_duration_seconds, duration_source,
           has_external_images, has_mathjax, has_sections, sections_source, created_at,
           display_number, display_title, original_title, dead_image_count, timing_mode
    FROM tests
    ${whereSql}
    ${orderSql}
    LIMIT ? OFFSET ?
  `;

  const rows = contentDb.prepare(selectSql).all(...params, pageSize, offset);

  // Transform and decorate rows with badges, overrides, and user attempt status
  const tests = rows.map((t) => {
    // Apply admin overrides if any
    const ov = overridesMap.get(t.id);
    const effectiveIsHidden = ov && ov.is_hidden !== null ? ov.is_hidden : t.is_hidden;
    const effectiveDuration = ov && ov.duration_seconds !== null ? ov.duration_seconds : t.duration_seconds;
    const displayTitle = ov && ov.custom_title ? ov.custom_title : (t.display_title || `Mock Test ${t.display_number || 1}`);
    const originalTitle = t.original_title || t.title;
    const effectiveTitle = ov && ov.custom_title ? ov.custom_title : t.title;

    // Badges: missingImages badge counts dead_image only
    const deadImageCount = t.dead_image_count || 0;
    const deadImagePct = t.total_questions > 0 ? (deadImageCount / t.total_questions) * 100 : 0;
    const hasMissingImagesBadge = deadImagePct > 10;
    const hasEstimatedTimeBadge = t.duration_source === 'estimated';

    // User attempt history
    const userAttempt = userAttemptsMap.get(t.id);
    const isAttempted = Boolean(userAttempt);

    return {
      id: t.id,
      version: t.version,
      title: effectiveTitle,
      displayTitle: displayTitle,
      originalTitle: originalTitle,
      displayNumber: t.display_number || 1,
      category: t.category,
      testType: t.test_type,
      subject: t.subject || 'Uncategorized',
      topic: t.topic,
      exam: t.exam,
      tier: t.tier,
      language: t.language,
      languages: t.languages,
      // Playable numbers
      playableQuestions: t.playable_questions,
      playableMarks: t.playable_marks,
      durationSeconds: effectiveDuration,
      durationSource: t.duration_source,
      timingMode: (ov && ov.timing_mode) || t.timing_mode || 'overall',
      sectionsSource: t.sections_source,
      hasSections: Boolean(t.has_sections),
      hasMathjax: Boolean(t.has_mathjax),
      isHidden: Boolean(effectiveIsHidden),
      // Computed badges
      badges: {
        missingImages: hasMissingImagesBadge,
        missingQuestionsCount: deadImageCount,
        missingPercentage: Math.round(deadImagePct),
        estimatedTime: hasEstimatedTimeBadge,
        attempted: isAttempted,
      },
      // Attempt details for current user
      attempt: isAttempted
        ? {
            bestScore: userAttempt.best_score,
            maxMarks: userAttempt.max_possible_score || t.playable_marks,
            scorePct: userAttempt.max_possible_score > 0
              ? Math.round((userAttempt.best_score / userAttempt.max_possible_score) * 100)
              : 0,
            attemptCount: userAttempt.attempt_count,
            lastAttemptedAt: userAttempt.last_attempted_at,
          }
        : null,
    };
  });

  const endTime = process.hrtime.bigint();
  const queryTimeMs = Number(endTime - startTime) / 1e6;

  res.json({
    tests,
    pagination: {
      page: pageNum,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
    queryTimeMs: Number(queryTimeMs.toFixed(2)),
  });
});

/**
 * GET /api/tests/filters
 * Returns distinct categories, subjects, and types for filter dropdowns
 */
router.get('/filters', (req, res) => {
  const contentDb = getContentDb();
  if (!contentDb) {
    return res.status(503).json({ error: 'Content database unavailable' });
  }

  const categories = contentDb.prepare(`
    SELECT category, COUNT(*) as count
    FROM tests
    WHERE is_current = 1 AND is_hidden = 0
    GROUP BY category
    ORDER BY count DESC
  `).all();

  const testTypes = contentDb.prepare(`
    SELECT test_type, COUNT(*) as count
    FROM tests
    WHERE is_current = 1 AND is_hidden = 0
    GROUP BY test_type
    ORDER BY count DESC
  `).all();

  const subjects = contentDb.prepare(`
    SELECT DISTINCT subject
    FROM tests
    WHERE is_current = 1 AND is_hidden = 0 AND subject IS NOT NULL
    ORDER BY subject ASC
  `).all().map((r) => r.subject);

  res.json({
    categories,
    testTypes,
    subjects,
  });
});

/**
 * PATCH /api/tests/:id/visibility (Admin only)
 * Toggle test visibility (Unhide / Hide) via test_overrides in users.db
 */
router.patch('/:id/visibility', requireAdmin, (req, res) => {
  const testId = req.params.id;
  const { isHidden } = req.body || {};

  if (typeof isHidden !== 'boolean' && typeof isHidden !== 'number') {
    return res.status(400).json({ error: 'isHidden (boolean) is required' });
  }

  const hiddenVal = isHidden ? 1 : 0;
  const now = new Date().toISOString();

  usersDb.prepare(`
    INSERT INTO test_overrides (test_id, is_hidden, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(test_id) DO UPDATE SET
      is_hidden = excluded.is_hidden,
      updated_at = excluded.updated_at
  `).run(testId, hiddenVal, now);

  res.json({
    message: `Test '${testId}' is now ${hiddenVal ? 'hidden' : 'visible'}`,
    testId,
    isHidden: Boolean(hiddenVal),
  });
});

/**
 * PATCH /api/tests/:id/duration (Admin only)
 * Update estimated test duration via test_overrides in users.db
 */
router.patch('/:id/duration', requireAdmin, (req, res) => {
  const testId = req.params.id;
  const { durationSeconds } = req.body || {};

  if (!Number.isInteger(durationSeconds) || durationSeconds <= 0) {
    return res.status(400).json({ error: 'durationSeconds must be a positive integer' });
  }

  const now = new Date().toISOString();

  usersDb.prepare(`
    INSERT INTO test_overrides (test_id, duration_seconds, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(test_id) DO UPDATE SET
      duration_seconds = excluded.duration_seconds,
      updated_at = excluded.updated_at
  `).run(testId, durationSeconds, now);

  res.json({
    message: `Test '${testId}' duration updated to ${durationSeconds} seconds`,
    testId,
    durationSeconds,
  });
});

/**
 * PATCH /api/tests/:id/title (Admin only)
 * Rename a test via test_overrides in users.db without shifting its display number
 */
router.patch('/:id/title', requireAdmin, (req, res) => {
  const testId = req.params.id;
  const { title } = req.body || {};

  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'title (non-empty string) is required' });
  }

  const cleanTitle = title.trim();
  const now = new Date().toISOString();

  usersDb.prepare(`
    INSERT INTO test_overrides (test_id, custom_title, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(test_id) DO UPDATE SET
      custom_title = excluded.custom_title,
      updated_at = excluded.updated_at
  `).run(testId, cleanTitle, now);

  res.json({
    message: `Test '${testId}' title updated to '${cleanTitle}'`,
    testId,
    title: cleanTitle,
  });
});

/**
 * GET /api/tests/:id/sections
 * Returns test sections, timing mode, and section durations
 */
router.get('/:id/sections', (req, res) => {
  const testId = req.params.id;
  const contentDb = getContentDb();
  if (!contentDb) return res.status(503).json({ error: 'Content database unavailable' });

  const test = contentDb.prepare('SELECT id, title, category, test_type, duration_seconds, timing_mode FROM tests WHERE id = ?').get(testId);
  if (!test) return res.status(404).json({ error: 'Test not found' });

  const rawSections = contentDb.prepare(`
    SELECT section_index, name, first_q, last_q, duration_seconds
    FROM test_sections
    WHERE test_id = ?
    ORDER BY section_index ASC
  `).all(testId);

  let sections = rawSections;
  if (sections.length === 0) {
    const qSecs = contentDb.prepare(`
      SELECT DISTINCT section_name
      FROM questions
      WHERE test_id = ?
      ORDER BY question_index ASC
    `).all(testId).map(q => q.section_name || 'General');

    sections = qSecs.map((name, idx) => ({
      section_index: idx,
      name,
      first_q: null,
      last_q: null,
      duration_seconds: 900
    }));
  }

  const isSingleSection = sections.length <= 1 || (sections.length === 1 && sections[0].name.toLowerCase() === 'general');

  const override = usersDb.prepare('SELECT duration_seconds, timing_mode, section_durations_json FROM test_overrides WHERE test_id = ?').get(testId);
  let overrideDurations = {};
  if (override && override.section_durations_json) {
    try { overrideDurations = JSON.parse(override.section_durations_json); } catch {}
  }

  const effectiveTimingMode = (override && override.timing_mode) || test.timing_mode || 'overall';
  const effectiveDuration = (override && override.duration_seconds) ? override.duration_seconds : test.duration_seconds;

  // Playable question count per section (what the candidate will actually see); sections with none are dropped
  const countStmt = contentDb.prepare(`
    SELECT COUNT(*) AS n FROM questions
    WHERE test_id = ? AND question_index BETWEEN ? AND ? AND media_missing = 0 AND unplayable_reason IS NULL
  `);
  const withCounts = sections.map((s) => ({
    ...s,
    questionCount: (s.first_q !== null && s.first_q !== undefined) ? countStmt.get(testId, s.first_q, s.last_q).n : null,
  }));
  const shownSections = withCounts.filter((s) => s.questionCount === null || s.questionCount > 0);

  // Proportional fallback so Instructions Modal matches POST /api/attempts when any shown section lacks a stored duration
  const needProp = shownSections.some((s) => !(overrideDurations[s.name] || s.duration_seconds));
  let propDurs = null;
  if (needProp && effectiveDuration && shownSections.length > 0) {
    const weights = shownSections.map((s) => s.questionCount || 1);
    const sumW = weights.reduce((a, b) => a + b, 0);
    propDurs = weights.map((w) => Math.round((effectiveDuration * w) / sumW));
    propDurs[propDurs.length - 1] = effectiveDuration - propDurs.slice(0, -1).reduce((a, b) => a + b, 0);
  }

  res.json({
    testId,
    title: test.title,
    category: test.category,
    testType: test.test_type,
    timingMode: effectiveTimingMode,
    isSingleSection,
    sections: shownSections.map((s, idx) => {
      const defDur = s.duration_seconds || (propDurs ? propDurs[idx] : 900);
      return {
        name: s.name,
        questionCount: s.questionCount,
        durationSeconds: overrideDurations[s.name] || defDur,
        defaultDurationSeconds: defDur,
      };
    })
  });
});

/**
 * PATCH /api/tests/:id/timing (Admin only)
 * Set timing mode (overall/sectional) and per-section durations
 */
router.patch('/:id/timing', requireAdmin, (req, res) => {
  const testId = req.params.id;
  const { timingMode, sectionDurations } = req.body || {};

  if (!timingMode || !['overall', 'sectional'].includes(timingMode)) {
    return res.status(400).json({ error: "timingMode must be 'overall' or 'sectional'" });
  }

  const contentDb = getContentDb();
  if (!contentDb) return res.status(503).json({ error: 'Content database unavailable' });

  // Check section count
  const rawSections = contentDb.prepare('SELECT COUNT(*) as count FROM test_sections WHERE test_id = ?').get(testId)?.count || 0;
  let secCount = rawSections;
  if (secCount === 0) {
    secCount = contentDb.prepare('SELECT COUNT(DISTINCT section_name) as count FROM questions WHERE test_id = ?').get(testId)?.count || 0;
  }

  if (timingMode === 'sectional' && secCount <= 1) {
    return res.status(400).json({
      error: 'Sectional timing is impossible for tests with only one section (General).'
    });
  }

  const sectionDurationsJson = sectionDurations ? JSON.stringify(sectionDurations) : null;
  const now = new Date().toISOString();

  usersDb.prepare(`
    INSERT INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(test_id) DO UPDATE SET
      timing_mode = excluded.timing_mode,
      section_durations_json = excluded.section_durations_json,
      updated_at = excluded.updated_at
  `).run(testId, timingMode, sectionDurationsJson, now);

  res.json({
    message: `Test '${testId}' timing mode updated to '${timingMode}'`,
    testId,
    timingMode,
    sectionDurations: sectionDurations || null
  });
});

/**
 * POST /api/tests/bulk-timing (Admin only)
 * Bulk update timing mode by category and test type
 */
router.post('/bulk-timing', requireAdmin, (req, res) => {
  const { category, testType, timingMode, sectionDurationSeconds } = req.body || {};

  if (!timingMode || !['overall', 'sectional'].includes(timingMode)) {
    return res.status(400).json({ error: "timingMode must be 'overall' or 'sectional'" });
  }

  const contentDb = getContentDb();
  if (!contentDb) return res.status(503).json({ error: 'Content database unavailable' });

  let sql = 'SELECT id, title FROM tests WHERE is_current = 1 AND is_hidden = 0';
  const params = [];
  if (category) {
    sql += ' AND category = ?';
    params.push(category);
  }
  if (testType) {
    sql += ' AND test_type = ?';
    params.push(testType);
  }

  const matchingTests = contentDb.prepare(sql).all(...params);
  let updatedCount = 0;
  let skippedSingleSectionCount = 0;
  const now = new Date().toISOString();

  const updateOverrideStmt = usersDb.prepare(`
    INSERT INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(test_id) DO UPDATE SET
      timing_mode = excluded.timing_mode,
      section_durations_json = excluded.section_durations_json,
      updated_at = excluded.updated_at
  `);

  const runBulk = usersDb.transaction(() => {
    for (const t of matchingTests) {
      if (timingMode === 'sectional') {
        const secRows = contentDb.prepare('SELECT name FROM test_sections WHERE test_id = ?').all(t.id);
        const distinctSecNames = secRows.length > 0
          ? secRows.map(s => s.name)
          : contentDb.prepare('SELECT DISTINCT section_name FROM questions WHERE test_id = ?').all(t.id).map(q => q.section_name || 'General');

        if (distinctSecNames.length <= 1) {
          skippedSingleSectionCount++;
          continue;
        }

        const secDurations = {};
        const dur = (Number(sectionDurationSeconds) && Number(sectionDurationSeconds) > 0) ? Number(sectionDurationSeconds) : 900;
        distinctSecNames.forEach(name => {
          secDurations[name] = dur;
        });

        updateOverrideStmt.run(t.id, timingMode, JSON.stringify(secDurations), now);
        updatedCount++;
      } else {
        updateOverrideStmt.run(t.id, timingMode, null, now);
        updatedCount++;
      }
    }
  });

  runBulk();

  res.json({
    message: `Bulk timing update complete: ${updatedCount} tests updated, ${skippedSingleSectionCount} single-section tests skipped.`,
    updatedCount,
    skippedSingleSectionCount,
    timingMode
  });
});

module.exports = router;
