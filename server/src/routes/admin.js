const express = require('express');
const { usersDb, getContentDb } = require('../db/connection');
const { hashPassword } = require('../utils/password');
const { requireAdmin } = require('../middleware/auth');
const { sanitizeCsvCell } = require('../services/analytics');

const router = express.Router();

// Enforce admin permission on all admin routes
router.use(requireAdmin);

/**
 * GET /api/admin/users
 * List all users with activity details
 */
router.get('/users', (req, res) => {
  const users = usersDb.prepare(`
    SELECT u.id, u.username, u.display_name, u.role, u.must_change_password,
           u.is_active, u.failed_login_count, u.locked_until, u.created_at, u.updated_at,
           (SELECT MAX(last_active_at) FROM sessions WHERE user_id = u.id) as last_active_at,
           (SELECT COUNT(*) FROM attempts WHERE user_id = u.id) as attempt_count
    FROM users u
    ORDER BY u.id ASC
  `).all();

  res.json({ users });
});

/**
 * POST /api/admin/users
 * Create a new user account
 */
router.post('/users', async (req, res) => {
  const { username, displayName, password, role } = req.body || {};

  if (!username || typeof username !== 'string' || !displayName || typeof displayName !== 'string') {
    return res.status(400).json({ error: 'Username and display name are required' });
  }

  const cleanUsername = username.trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,30}$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'Username must be 3-30 characters (letters, numbers, underscores, hyphens only)' });
  }

  const userRole = role === 'admin' ? 'admin' : 'member';
  const initialPassword = (typeof password === 'string' && password.length >= 8)
    ? password
    : `${cleanUsername}@123`;

  // Check unique username
  const existing = usersDb.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
  if (existing) {
    return res.status(409).json({ error: `Username '${cleanUsername}' already exists` });
  }

  const trimmedDisplayName = displayName.trim();
  if (trimmedDisplayName.length < 2 || trimmedDisplayName.length > 40) {
    return res.status(400).json({ error: 'Display name must be between 2 and 40 characters' });
  }
  const cleanDisplayName = trimmedDisplayName
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const nameConflict = usersDb.prepare(`
    SELECT id FROM users
    WHERE LOWER(display_name) = LOWER(?) AND is_active = 1
  `).get(cleanDisplayName);
  if (nameConflict) {
    return res.status(409).json({ error: `Display name '${trimmedDisplayName}' is already in use by an active candidate` });
  }

  const hash = await hashPassword(initialPassword);
  const now = new Date().toISOString();

  const stmt = usersDb.prepare(`
    INSERT INTO users (
      username, password_hash, display_name, role,
      must_change_password, is_active, failed_login_count,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, 1, 1, 0, ?, ?)
  `);

  const info = stmt.run(cleanUsername, hash, cleanDisplayName, userRole, now, now);

  res.status(201).json({
    message: 'User created successfully',
    user: {
      id: info.lastInsertRowid,
      username: cleanUsername,
      displayName: cleanDisplayName,
      role: userRole,
      mustChangePassword: true,
      initialPassword, // Returned once for the admin to distribute
    },
  });
});

/**
 * PATCH /api/admin/users/:id
 * Update user status, role, display name, or reset password
 */
router.patch('/users/:id', async (req, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID' });
  }

  const user = usersDb.prepare('SELECT id, username, display_name, role FROM users WHERE id = ?').get(targetId);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  const { displayName, isActive, role, resetPassword } = req.body || {};
  const updates = [];
  const params = [];
  const now = new Date().toISOString();

  if (displayName !== undefined && displayName !== null) {
    if (typeof displayName !== 'string') {
      return res.status(400).json({ error: 'Display name must be a string' });
    }
    const trimmed = displayName.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      return res.status(400).json({ error: 'Display name must be between 2 and 40 characters' });
    }

    // Escape HTML special characters
    const cleanDisplayName = trimmed
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    // Case-insensitive uniqueness check among active users
    const conflict = usersDb.prepare(`
      SELECT id, username FROM users
      WHERE LOWER(display_name) = LOWER(?) AND is_active = 1 AND id != ?
    `).get(cleanDisplayName, targetId);

    if (conflict) {
      return res.status(409).json({ error: `Display name '${trimmed}' is already in use by another active candidate` });
    }

    if (cleanDisplayName !== user.display_name) {
      // Audit log name change
      usersDb.prepare(`
        INSERT INTO name_change_logs (user_id, changed_by, old_name, new_name, changed_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(targetId, req.user.id, user.display_name || '', cleanDisplayName, now);

      updates.push('display_name = ?');
      params.push(cleanDisplayName);
    }
  }

  if (typeof isActive === 'boolean' || typeof isActive === 'number') {
    const activeVal = isActive ? 1 : 0;
    // Prevent admin from deactivating themselves
    if (targetId === req.user.id && activeVal === 0) {
      return res.status(400).json({ error: 'You cannot deactivate your own account' });
    }
    updates.push('is_active = ?');
    params.push(activeVal);

    if (activeVal === 0) {
      // Invalidate all active sessions for this user
      usersDb.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }
  }

  if (role === 'admin' || role === 'member') {
    // Prevent admin from demoting themselves
    if (targetId === req.user.id && role !== 'admin') {
      return res.status(400).json({ error: 'You cannot remove your own admin role' });
    }
    updates.push('role = ?');
    params.push(role);
  }

  if (typeof resetPassword === 'string' && resetPassword.length >= 8) {
    const hash = await hashPassword(resetPassword);
    updates.push('password_hash = ?');
    params.push(hash);
    updates.push('must_change_password = 1');
    updates.push('failed_login_count = 0');
    updates.push('locked_until = NULL');
    // Invalidate sessions so user must log in with new password
    usersDb.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No valid updates provided' });
  }

  updates.push('updated_at = ?');
  params.push(now);
  params.push(targetId);

  usersDb.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);

  const updated = usersDb.prepare(`
    SELECT id, username, display_name, role, must_change_password, is_active, created_at, updated_at
    FROM users WHERE id = ?
  `).get(targetId);

  res.json({
    message: 'User updated successfully',
    user: updated,
  });
});

/**
 * DELETE /api/admin/users/:id
 * Delete user account and cascade sessions/attempts
 */
router.delete('/users/:id', (req, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }

  const info = usersDb.prepare('DELETE FROM users WHERE id = ?').run(targetId);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'User not found' });
  }

  res.json({ message: 'User deleted successfully' });
});

/**
 * GET /api/admin/dashboard
 * Administrative overview of study group activity and question difficulties
 */
router.get('/dashboard', (req, res) => {
  const contentDb = getContentDb();

  // 1. Per-user activity metrics
  const userRows = usersDb.prepare(`
    SELECT u.id, u.username, u.display_name, u.role, u.is_active,
           (SELECT MAX(last_active_at) FROM sessions WHERE user_id = u.id) as last_active_at,
           COUNT(a.id) as total_attempts,
           SUM(CASE WHEN a.status IN ('submitted', 'auto_submitted') THEN 1 ELSE 0 END) as completed_attempts,
           AVG(CASE WHEN a.status IN ('submitted', 'auto_submitted') THEN a.total_score ELSE NULL END) as avg_score,
           AVG(CASE WHEN a.status IN ('submitted', 'auto_submitted') THEN a.accuracy_pct ELSE NULL END) as avg_accuracy
    FROM users u
    LEFT JOIN attempts a ON u.id = a.user_id
    GROUP BY u.id
    ORDER BY u.id ASC
  `).all();

  const users = userRows.map((u) => {
    const total = u.total_attempts || 0;
    const completed = u.completed_attempts || 0;
    const completionRate = total > 0 ? Number(((completed / total) * 100).toFixed(1)) : 0;
    return {
      id: u.id,
      username: u.username,
      displayName: u.display_name,
      role: u.role,
      isActive: Boolean(u.is_active),
      lastActiveAt: u.last_active_at,
      totalAttempts: total,
      completedAttempts: completed,
      completionRate,
      avgScore: u.avg_score !== null ? Number(u.avg_score.toFixed(2)) : 0,
      avgAccuracy: u.avg_accuracy !== null ? Number(u.avg_accuracy.toFixed(1)) : 0,
    };
  });

  // 2. Group mock coverage
  const distinctAttemptedMocks = usersDb.prepare(`
    SELECT COUNT(DISTINCT test_id) as count FROM attempts WHERE status IN ('submitted', 'auto_submitted')
  `).get()?.count || 0;

  const totalCatalogMocks = contentDb ? contentDb.prepare(`
    SELECT COUNT(*) as count FROM tests WHERE is_current = 1
  `).get()?.count || 0 : 0;

  // 3. Question difficulty analysis (across all group attempts)
  const questionPerformance = usersDb.prepare(`
    SELECT a.test_id, ar.question_index, ar.section_name, ar.subject, ar.topic,
           COUNT(*) as impressions,
           SUM(CASE WHEN ar.chosen_option IS NOT NULL THEN 1 ELSE 0 END) as attempts,
           SUM(CASE WHEN ar.is_correct = 1 THEN 1 ELSE 0 END) as correct,
           SUM(CASE WHEN ar.is_correct = 0 THEN 1 ELSE 0 END) as incorrect,
           SUM(CASE WHEN ar.chosen_option IS NULL THEN 1 ELSE 0 END) as skipped
    FROM attempt_responses ar
    JOIN attempts a ON ar.attempt_id = a.id
    WHERE a.status IN ('submitted', 'auto_submitted')
    GROUP BY a.test_id, ar.question_index
    HAVING impressions >= 3
  `).all();

  const mostMissed = questionPerformance
    .filter((q) => q.attempts >= 3)
    .map((q) => ({
      testId: q.test_id,
      questionIndex: q.question_index,
      sectionName: q.section_name || 'General',
      subject: q.subject || 'Uncategorized',
      topic: q.topic || 'General',
      attempts: q.attempts,
      incorrect: q.incorrect,
      accuracyPct: Number(((q.correct / q.attempts) * 100).toFixed(1)),
    }))
    .sort((a, b) => a.accuracyPct - b.accuracyPct)
    .slice(0, 10);

  const mostSkipped = questionPerformance
    .map((q) => ({
      testId: q.test_id,
      questionIndex: q.question_index,
      sectionName: q.section_name || 'General',
      subject: q.subject || 'Uncategorized',
      topic: q.topic || 'General',
      impressions: q.impressions,
      skipped: q.skipped,
      skipRatePct: Number(((q.skipped / q.impressions) * 100).toFixed(1)),
    }))
    .sort((a, b) => b.skipRatePct - a.skipRatePct)
    .slice(0, 10);

  res.json({
    users,
    coverage: {
      distinctAttemptedMocks,
      totalCatalogMocks,
      coveragePct: totalCatalogMocks > 0 ? Number(((distinctAttemptedMocks / totalCatalogMocks) * 100).toFixed(1)) : 0,
    },
    questionDifficulty: {
      mostMissed,
      mostSkipped,
    },
  });
});

/**
 * GET /api/admin/export/attempts.csv
 * Export attempts with strict CSV-injection protection and zero credential leakage
 */
router.get('/export/attempts.csv', (req, res) => {
  const attempts = usersDb.prepare(`
    SELECT a.id, a.user_id, u.display_name, a.test_id, a.status,
           a.started_at, a.submitted_at, a.total_score, a.max_possible_score,
           a.accuracy_pct, a.time_taken_seconds
    FROM attempts a
    JOIN users u ON a.user_id = u.id
    ORDER BY a.started_at DESC
  `).all();

  const headers = [
    'attempt_id', 'user_id', 'display_name', 'test_id', 'status',
    'started_at', 'submitted_at', 'total_score', 'max_possible_score',
    'accuracy_pct', 'time_taken_seconds',
  ];

  const lines = [headers.join(',')];
  for (const a of attempts) {
    const row = [
      sanitizeCsvCell(a.id),
      sanitizeCsvCell(a.user_id),
      sanitizeCsvCell(a.display_name),
      sanitizeCsvCell(a.test_id),
      sanitizeCsvCell(a.status),
      sanitizeCsvCell(a.started_at),
      sanitizeCsvCell(a.submitted_at),
      sanitizeCsvCell(a.total_score),
      sanitizeCsvCell(a.max_possible_score),
      sanitizeCsvCell(a.accuracy_pct),
      sanitizeCsvCell(a.time_taken_seconds),
    ];
    lines.push(row.join(','));
  }

  const UTF8_BOM = '\uFEFF';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="attempts.csv"');
  res.send(UTF8_BOM + lines.join('\r\n'));
});

/**
 * GET /api/admin/export/responses.csv
 * Export item-level responses with strict CSV-injection protection
 */
router.get('/export/responses.csv', (req, res) => {
  const responses = usersDb.prepare(`
    SELECT ar.attempt_id, a.user_id, u.display_name, a.test_id, ar.question_index,
           ar.section_name, ar.subject, ar.topic, ar.chosen_option, ar.is_correct,
           ar.status, ar.time_spent_seconds
    FROM attempt_responses ar
    JOIN attempts a ON ar.attempt_id = a.id
    JOIN users u ON a.user_id = u.id
    ORDER BY ar.attempt_id ASC, ar.question_index ASC
  `).all();

  const headers = [
    'attempt_id', 'user_id', 'display_name', 'test_id', 'question_index',
    'section_name', 'subject', 'topic', 'chosen_option', 'is_correct',
    'status', 'time_spent_seconds',
  ];

  const lines = [headers.join(',')];
  for (const r of responses) {
    const row = [
      sanitizeCsvCell(r.attempt_id),
      sanitizeCsvCell(r.user_id),
      sanitizeCsvCell(r.display_name),
      sanitizeCsvCell(r.test_id),
      sanitizeCsvCell(r.question_index),
      sanitizeCsvCell(r.section_name),
      sanitizeCsvCell(r.subject),
      sanitizeCsvCell(r.topic),
      sanitizeCsvCell(r.chosen_option),
      sanitizeCsvCell(r.is_correct),
      sanitizeCsvCell(r.status),
      sanitizeCsvCell(r.time_spent_seconds),
    ];
    lines.push(row.join(','));
  }

  const UTF8_BOM = '\uFEFF';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="responses.csv"');
  res.send(UTF8_BOM + lines.join('\r\n'));
});

module.exports = router;
