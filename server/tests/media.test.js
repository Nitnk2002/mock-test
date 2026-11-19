const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');

// Setup isolated test database for users
const testUsersDbPath = path.join(__dirname, 'test_users_media.db');
if (fs.existsSync(testUsersDbPath)) {
  try { fs.unlinkSync(testUsersDbPath); } catch {}
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'media_admin';
process.env.ADMIN_PASSWORD = 'MediaAdminPass@123';
process.env.NODE_ENV = 'test';

const { usersDb } = require('../src/db/connection');
const { seedAdmin } = require('../src/db/seed');
const app = require('../src/index');

let server;
let baseUrl;
let userCookie;
let testMediaHash;
const mediaDir = path.resolve(__dirname, '..', 'data', 'media');

test.before(async () => {
  await seedAdmin();

  if (!fs.existsSync(mediaDir)) {
    fs.mkdirSync(mediaDir, { recursive: true });
  }

  // Create a dummy valid PNG file (8-byte PNG header + dummy bytes)
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const testPngBuffer = Buffer.concat([pngHeader, Buffer.from('IHDR_DUMMY_IMAGE_BYTES')]);
  testMediaHash = crypto.createHash('sha256').update(testPngBuffer).digest('hex');
  fs.writeFileSync(path.join(mediaDir, testMediaHash), testPngBuffer);

  // Start HTTP server on dynamic port
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;

  // Log in user to get session cookie
  const loginRes = await new Promise((resolve, reject) => {
    const postData = JSON.stringify({ username: 'media_admin', password: 'MediaAdminPass@123' });
    const req = http.request(new URL('/api/auth/login', baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) },
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, cookies: res.headers['set-cookie'] }));
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });

  userCookie = loginRes.cookies ? loginRes.cookies[0].split(';')[0] : '';
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  // Clean up created media test file
  if (testMediaHash && fs.existsSync(path.join(mediaDir, testMediaHash))) {
    try { fs.unlinkSync(path.join(mediaDir, testMediaHash)); } catch {}
  }
  if (fs.existsSync(testUsersDbPath)) {
    try { fs.unlinkSync(testUsersDbPath); } catch {}
  }
});

function fetchMedia(urlPath, cookie) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (cookie) headers['Cookie'] = cookie;
    const req = http.get(new URL(urlPath, baseUrl), { headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on('error', reject);
  });
}

test('Media Security: 401 unauthenticated request to /api/media/:hash', async () => {
  const res = await fetchMedia(`/api/media/${testMediaHash}`);
  assert.strictEqual(res.status, 401);
});

test('Media Security: Rejects directory traversal and invalid hash formats with 400', async () => {
  const badHashes = [
    '../etc/passwd',
    '..%2F..%2Fetc%2Fpasswd',
    '../../server/src/index.js',
    'invalid-short-hash',
    '1234567890abcdef',
    'z'.repeat(64), // Non-hex characters
  ];

  for (const bad of badHashes) {
    const res = await fetchMedia(`/api/media/${bad}`, userCookie);
    assert.ok(res.status === 400 || res.status === 404, `Hash "${bad}" should return 400 or 404, got ${res.status}`);
  }
});

test('Media Security: Non-existent 64-char hash returns 404', async () => {
  const dummyHash = '0'.repeat(64);
  const res = await fetchMedia(`/api/media/${dummyHash}`, userCookie);
  assert.strictEqual(res.status, 404);
});

test('Media Serving: Valid image hash returns 200 with nosniff and long-term cache headers', async () => {
  const res = await fetchMedia(`/api/media/${testMediaHash}`, userCookie);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers['content-type'], 'image/png');
  assert.strictEqual(res.headers['x-content-type-options'], 'nosniff');
  assert.strictEqual(res.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.ok(res.body.length > 12, 'Image body must be served');
});
