const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';
const DEFAULT_PASSWORDS = ['admin@123', 'admin123', 'admin', 'password', '12345678'];

if (isProduction) {
  const adminPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (!adminPass || DEFAULT_PASSWORDS.includes(adminPass.toLowerCase())) {
    throw new Error(
      'FATAL CONFIGURATION ERROR: In production (NODE_ENV=production), ADMIN_PASSWORD environment variable ' +
      'must be explicitly provided with a strong, non-default value.'
    );
  }
  const secret = process.env.SESSION_SECRET || '';
  if (secret.length < 32 || secret.startsWith('REPLACE_WITH')) {
    throw new Error(
      'FATAL CONFIGURATION ERROR: In production, SESSION_SECRET must be set to a random string of at least 32 characters ' +
      '(generate with: openssl rand -hex 32).'
    );
  }
}

module.exports = {
  NODE_ENV,
  PORT: Number(process.env.PORT || 3000),
  HOST: process.env.HOST || '127.0.0.1',
  USERS_DB_PATH: process.env.USERS_DB_PATH || process.env.APP_DB_PATH || path.join(ROOT_DIR, 'data', 'users.db'),
  APP_DB_PATH: process.env.USERS_DB_PATH || process.env.APP_DB_PATH || path.join(ROOT_DIR, 'data', 'users.db'),
  CONTENT_DB_PATH: process.env.CONTENT_DB_PATH || path.join(ROOT_DIR, 'data', 'content.db'),
  SESSION_SECRET: process.env.SESSION_SECRET || 'dev-insecure-session-secret-change-in-prod',
  ADMIN_USERNAME: process.env.ADMIN_USERNAME || 'admin',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || (isProduction ? null : 'Admin@123'),
  MEDIA_MIRRORED: process.env.MEDIA_MIRRORED === 'true',
  TRUST_PROXY: process.env.TRUST_PROXY !== undefined
    ? (process.env.TRUST_PROXY === 'true' ? true : (process.env.TRUST_PROXY === 'false' ? false : (!isNaN(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY)))
    : 1,
  RESOURCE_PROFILE: (process.env.RESOURCE_PROFILE || 'small').toLowerCase(),
  SQLITE_CONTENT_CACHE_KB: Number(process.env.SQLITE_CONTENT_CACHE_KB || ((process.env.RESOURCE_PROFILE || 'small').toLowerCase() === 'large' ? 262144 : 65536)),
  SQLITE_CONTENT_MMAP_BYTES: Number(process.env.SQLITE_CONTENT_MMAP_BYTES || ((process.env.RESOURCE_PROFILE || 'small').toLowerCase() === 'large' ? 536870912 : 67108864)),
  SQLITE_USERS_CACHE_KB: Number(process.env.SQLITE_USERS_CACHE_KB || ((process.env.RESOURCE_PROFILE || 'small').toLowerCase() === 'large' ? 65536 : 16384)),
};
