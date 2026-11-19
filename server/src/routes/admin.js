const express = require('express');
const { usersDb } = require('../db/connection');
const { hashPassword } = require('../utils/password');
const { requireAdmin } = require('../middleware/auth');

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

  const hash = await hashPassword(initialPassword);
  const now = new Date().toISOString();

  const stmt = usersDb.prepare(`
    INSERT INTO users (
      username, password_hash, display_name, role,
      must_change_password, is_active, failed_login_count,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, 1, 1, 0, ?, ?)
  `);

  const info = stmt.run(cleanUsername, hash, displayName.trim(), userRole, now, now);

  res.status(201).json({
    message: 'User created successfully',
    user: {
      id: info.lastInsertRowid,
      username: cleanUsername,
      displayName: displayName.trim(),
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

  const user = usersDb.prepare('SELECT id, username, role FROM users WHERE id = ?').get(targetId);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  const { displayName, isActive, role, resetPassword } = req.body || {};
  const updates = [];
  const params = [];
  const now = new Date().toISOString();

  if (typeof displayName === 'string' && displayName.trim().length > 0) {
    updates.push('display_name = ?');
    params.push(displayName.trim());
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

module.exports = router;
