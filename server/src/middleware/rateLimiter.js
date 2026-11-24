const rateLimit = require('express-rate-limit');

/**
 * IP-based login rate limiter:
 * Limits brute force requests to 20 failed attempts per 15 minutes per IP.
 * Successful logins do not count against this limit.
 */
const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many failed login attempts from this IP. Please try again after 15 minutes.',
  },
});

/**
 * General API rate limiter
 */
const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 600, // 600 req/min per IP (study groups may share one NAT IP; autosave is chatty)
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Rate limit exceeded. Please slow down.',
  },
});

module.exports = {
  loginIpLimiter,
  apiLimiter,
};
