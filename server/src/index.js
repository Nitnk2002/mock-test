const express = require('express');
const path = require('path');
const fs = require('fs');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const config = require('./config');
const securityHeaders = require('./middleware/securityHeaders');
const { usersDb, appDb, getContentDb, closeDatabases } = require('./db/connection');
const { apiLimiter } = require('./middleware/rateLimiter');
const { authenticateSession } = require('./middleware/auth');
const { seedAdmin } = require('./db/seed');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const testsRoutes = require('./routes/tests');
const attemptsRoutes = require('./routes/attempts');
const bookmarksRoutes = require('./routes/bookmarks');
const mediaRoutes = require('./routes/media');
const analyticsRoutes = require('./routes/analytics');

const app = express();

app.disable('x-powered-by');

// Trust proxy setting
app.set('trust proxy', config.TRUST_PROXY);

// Security headers & compression
app.use(securityHeaders);
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Authenticate session cookie if present on any request
app.use(authenticateSession);

// Vendored assets (MathJax, Font Awesome)
app.use('/vendor', express.static(path.join(__dirname, '..', 'public', 'vendor'), {
  maxAge: '30d',
  immutable: true,
}));

// Health check endpoints (public, unauthenticated, leaks zero private info)
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

app.get('/healthz', (req, res) => {
  try {
    const userCheck = usersDb.prepare('SELECT 1 as ok').get()?.ok === 1;
    const cDb = getContentDb();
    const contentCheck = cDb ? (cDb.prepare('SELECT 1 as ok').get()?.ok === 1) : false;

    if (!userCheck) {
      return res.status(503).json({ status: 'degraded', usersDb: 'down' });
    }

    res.json({
      status: 'ok',
      usersDb: 'ok',
      contentDb: contentCheck ? 'ok' : 'unmounted',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({ status: 'error', error: 'Database check failed' });
  }
});

// Robots.txt - Disallow all crawling
app.get('/robots.txt', (req, res) => {
  res.type('text/plain');
  res.sendFile(path.join(__dirname, '..', 'public', 'robots.txt'));
});

// Disable caching for all API endpoints
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// API Routes
app.use('/api', apiLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/tests', testsRoutes);
app.use('/api/attempts', attemptsRoutes);
app.use('/api/bookmarks', bookmarksRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/analytics', analyticsRoutes);

// Serve client build if available (production or local static testing)
const clientDist = path.resolve(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  // Long-term immutable caching for hashed client bundles
  app.use('/assets', express.static(path.join(clientDist, 'assets'), {
    maxAge: '1y',
    immutable: true,
  }));
  // Normal static with no-cache on HTML entry point
  app.use(express.static(clientDist, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      }
    },
  }));
  app.get('*', (req, res, next) => {
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/vendor/') ||
      req.path.startsWith('/healthz') ||
      req.path.startsWith('/test-') ||
      path.extname(req.path) !== ''
    ) {
      return next();
    }
    if (req.accepts('html')) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return res.sendFile(path.join(clientDist, 'index.html'));
    }
    next();
  });
}

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

if (require.main === module) {
  seedAdmin()
    .catch((err) => console.error('Failed to auto-seed admin:', err))
    .finally(() => {
      const server = app.listen(config.PORT, config.HOST, () => {
        console.log(`Server listening on http://${config.HOST}:${config.PORT} [${config.NODE_ENV}] [Profile: ${config.RESOURCE_PROFILE.toUpperCase()}]`);
        console.log(`Active Resource Profile: ${config.RESOURCE_PROFILE} (contentCache: ${config.SQLITE_CONTENT_CACHE_KB}KB, mmap: ${config.SQLITE_CONTENT_MMAP_BYTES / (1024 * 1024)}MB, usersCache: ${config.SQLITE_USERS_CACHE_KB}KB)`);
      });
      server.keepAliveTimeout = 65 * 1000; // > proxy idle timeout to avoid 502s
      server.headersTimeout = 66 * 1000;

      // Graceful shutdown: stop accepting, flush WAL, close DBs
      let shuttingDown = false;
      const shutdown = (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`${signal} received, shutting down gracefully...`);
        server.close(() => {
          closeDatabases();
          process.exit(0);
        });
        setTimeout(() => { closeDatabases(); process.exit(1); }, 10000).unref();
      };
      process.on('SIGTERM', () => shutdown('SIGTERM'));
      process.on('SIGINT', () => shutdown('SIGINT'));
    });
}

module.exports = app;
