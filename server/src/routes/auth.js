const express = require('express');
const { usersDb } = require('../db/connection');
const { hashPassword, verifyPassword } = require('../utils/password');
const { createSession, destroySession, requireAuth } = require('../middleware/auth');
const { loginIpLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

/**
 * POST /api/auth/login
 * User login with rate limiting and brute force lockout
 */
router.post('/login', loginIpLimiter, async (req, res) => {
  const { username, password } = req.body || {};

  if (!username || typeof username !== 'string' || !password || typeof password !== 'string') {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  const cleanUsername = username.trim();
  const now = new Date();

  const user = usersDb.prepare(`
    SELECT id, username, password_hash, display_name, role,
           must_change_password, is_active, failed_login_count, locked_until
    FROM users
    WHERE username = ?
  `).get(cleanUsername);

  if (!user) {
    // Prevent user enumeration by running dummy verify
    await verifyPassword('$argon2id$v=19$m=65536,t=3,p=1$c29tZXNhbHQ$RdescudvJCsgqlrq-OEQ', password);
    return res.status(401).json({ error: 'Invalid username or password' });
  }

  // Check account lockout
  if (user.locked_until) {
    const lockedUntil = new Date(user.locked_until);
    if (lockedUntil > now) {
      const minutesRemaining = Math.ceil((lockedUntil.getTime() - now.getTime()) / 60000);
      return res.status(423).json({
        error: `Account is temporarily locked due to multiple failed login attempts. Please try again in ${minutesRemaining} minute(s).`,
      });
    } else {
      // Lockout expired, reset
      usersDb.prepare('UPDATE users SET locked_until = NULL, failed_login_count = 0 WHERE id = ?').run(user.id);
      user.failed_login_count = 0;
    }
  }

  // Check if account is active
  if (!user.is_active) {
    return res.status(403).json({ error: 'Account is deactivated. Please contact your administrator.' });
  }

  // Verify password
  const isValid = await verifyPassword(user.password_hash, password);
  if (!isValid) {
    const newFailCount = (user.failed_login_count || 0) + 1;
    let lockUntilStr = null;

    if (newFailCount >= 10) {
      const lockUntil = new Date(now.getTime() + 15 * 60 * 1000); // 15 minutes lockout
      lockUntilStr = lockUntil.toISOString();
      usersDb.prepare('UPDATE users SET failed_login_count = ?, locked_until = ? WHERE id = ?').run(newFailCount, lockUntilStr, user.id);
      return res.status(423).json({
        error: 'Too many failed login attempts. Account is locked for 15 minutes.',
      });
    }

    usersDb.prepare('UPDATE users SET failed_login_count = ? WHERE id = ?').run(newFailCount, user.id);
    return res.status(401).json({ error: 'Invalid username or password' });
  }

  // Login successful -> reset counters
  usersDb.prepare(`
    UPDATE users
    SET failed_login_count = 0, locked_until = NULL, updated_at = ?
    WHERE id = ?
  `).run(now.toISOString(), user.id);

  // Create session and set HttpOnly cookie
  createSession(user.id, req, res);

  res.json({
    user: {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      role: user.role,
      mustChangePassword: Boolean(user.must_change_password),
    },
  });
});

/**
 * POST /api/auth/logout
 * Destroys session and clears cookie
 */
router.post('/logout', (req, res) => {
  destroySession(req, res);
  res.json({ message: 'Logged out successfully' });
});

/**
 * GET /api/auth/me
 * Returns current authenticated user
 */
router.get('/me', (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  res.json({
    user: req.user,
  });
});

/**
 * POST /api/auth/change-password
 * Allows user to change their password
 */
router.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current password and new password are required' });
  }

  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long' });
  }

  const user = usersDb.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  const isCurrentValid = await verifyPassword(user.password_hash, currentPassword);
  if (!isCurrentValid) {
    return res.status(400).json({ error: 'Incorrect current password' });
  }

  const newHash = await hashPassword(newPassword);
  const now = new Date().toISOString();

  usersDb.prepare(`
    UPDATE users
    SET password_hash = ?, must_change_password = 0, updated_at = ?
    WHERE id = ?
  `).run(newHash, now, req.user.id);

  // Update session state
  req.user.mustChangePassword = false;

  res.json({ message: 'Password updated successfully' });
});

module.exports = router;
