const crypto = require('crypto');
const { usersDb } = require('../db/connection');
const config = require('../config');

const SESSION_COOKIE = 'mocktest_session';
const SESSION_DURATION_DAYS = 14;
const MAX_SESSION_DAYS = 90;

function getCookieOptions() {
  const isProd = config.NODE_ENV === 'production';
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
  };
}

/**
 * Create a new user session and send the HttpOnly session cookie
 */
function createSession(userId, req, res) {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000);
  
  const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || null;
  const userAgent = req.headers['user-agent'] || null;

  usersDb.prepare(`
    INSERT INTO sessions (id, user_id, created_at, expires_at, last_active_at, ip_address, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    sessionId,
    userId,
    now.toISOString(),
    expiresAt.toISOString(),
    now.toISOString(),
    typeof ip === 'string' ? ip.slice(0, 100) : null,
    typeof userAgent === 'string' ? userAgent.slice(0, 500) : null
  );

  res.cookie(SESSION_COOKIE, sessionId, {
    ...getCookieOptions(),
    maxAge: SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000,
  });

  return sessionId;
}

/**
 * Destroy the current session from database and clear the cookie
 */
function destroySession(req, res) {
  const sessionId = req.cookies && req.cookies[SESSION_COOKIE];
  if (sessionId) {
    try {
      usersDb.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    } catch (err) {
      console.error('Error deleting session:', err);
    }
  }

  res.clearCookie(SESSION_COOKIE, getCookieOptions());
}

/**
 * Authenticate session from cookie and attach req.user
 */
function authenticateSession(req, res, next) {
  const sessionId = req.cookies && req.cookies[SESSION_COOKIE];
  if (!sessionId) {
    req.user = null;
    return next();
  }

  try {
    const now = new Date();
    const session = usersDb.prepare(`
      SELECT s.id, s.user_id, s.created_at as session_created_at, s.expires_at, s.last_active_at,
             u.id as user_id, u.username, u.display_name, u.role, u.must_change_password, u.is_active
      FROM sessions s
      JOIN users u ON s.user_id = u.id
      WHERE s.id = ?
    `).get(sessionId);

    if (!session || !session.is_active) {
      if (session && !session.is_active) {
        // User account disabled, delete session
        usersDb.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
      }
      res.clearCookie(SESSION_COOKIE, getCookieOptions());
      req.user = null;
      return next();
    }

    const expiresAt = new Date(session.expires_at);
    const createdAt = new Date(session.session_created_at);
    const absoluteMax = new Date(createdAt.getTime() + MAX_SESSION_DAYS * 24 * 60 * 60 * 1000);

    // Expired or reached absolute lifetime limit
    if (now > expiresAt || now > absoluteMax) {
      usersDb.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
      res.clearCookie(SESSION_COOKIE, getCookieOptions());
      req.user = null;
      return next();
    }

    // Attach user to request
    req.user = {
      id: session.user_id,
      username: session.username,
      displayName: session.display_name,
      role: session.role,
      mustChangePassword: Boolean(session.must_change_password),
    };
    req.sessionId = sessionId;

    // Rolling session update: extend expiry if last active > 5 minutes ago
    const lastActive = new Date(session.last_active_at);
    if (now.getTime() - lastActive.getTime() > 5 * 60 * 1000) {
      const newExpiresAt = new Date(
        Math.min(
          now.getTime() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000,
          absoluteMax.getTime()
        )
      );
      usersDb.prepare(`
        UPDATE sessions
        SET last_active_at = ?, expires_at = ?
        WHERE id = ?
      `).run(now.toISOString(), newExpiresAt.toISOString(), sessionId);
    }

    next();
  } catch (err) {
    console.error('Session authentication error:', err);
    req.user = null;
    next();
  }
}

/**
 * Middleware: Require active logged-in user
 */
function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

/**
 * Middleware: Require admin role
 */
function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

module.exports = {
  SESSION_COOKIE,
  createSession,
  destroySession,
  authenticateSession,
  requireAuth,
  requireAdmin,
};
