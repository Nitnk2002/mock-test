const express = require('express');
const path = require('path');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const config = require('./config');
const securityHeaders = require('./middleware/securityHeaders');
const { appDb, getContentDb } = require('./db/connection');

const app = express();

app.disable('x-powered-by');

// Trust proxy setting
app.set('trust proxy', config.TRUST_PROXY);

// Security headers & compression
app.use(securityHeaders);
app.use(compression());
app.use(express.json());
app.use(cookieParser());

// Vendored assets (MathJax, Font Awesome)
app.use('/vendor', express.static(path.join(__dirname, '..', 'public', 'vendor'), {
  maxAge: '30d',
  immutable: true,
}));

// Health check endpoint (public, unauthenticated, leaks no private info)
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// Serve client build in production
if (config.NODE_ENV === 'production') {
  const clientDist = path.resolve(__dirname, '..', '..', 'client', 'dist');
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/vendor/')) {
      return next();
    }
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

if (require.main === module) {
  app.listen(config.PORT, config.HOST, () => {
    console.log(`Server listening on http://${config.HOST}:${config.PORT} [${config.NODE_ENV}]`);
  });
}

module.exports = app;
