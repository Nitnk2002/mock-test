const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

module.exports = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT || 3000),
  HOST: process.env.HOST || '127.0.0.1',
  APP_DB_PATH: process.env.APP_DB_PATH || path.join(ROOT_DIR, 'data', 'app.db'),
  CONTENT_DB_PATH: process.env.CONTENT_DB_PATH || path.join(ROOT_DIR, 'data', 'content.db'),
  SESSION_SECRET: process.env.SESSION_SECRET || 'dev-insecure-session-secret-change-in-prod',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'admin123',
  TRUST_PROXY: Number(process.env.TRUST_PROXY || 1),
};
