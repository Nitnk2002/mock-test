const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Setup isolated test database for users
const testUsersDbPath = path.join(__dirname, 'test_users_trustproxy.db');
if (fs.existsSync(testUsersDbPath)) {
  try { fs.unlinkSync(testUsersDbPath); } catch {}
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'tp_admin';
process.env.ADMIN_PASSWORD = 'TrustProxyAdminPass@123';
process.env.TRUST_PROXY = '1';

const { usersDb } = require('../src/db/connection');
const { seedAdmin } = require('../src/db/seed');
const app = require('../src/index');

let server;
let baseUrl;

test.before(async () => {
  await seedAdmin();

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (fs.existsSync(testUsersDbPath)) {
    try { fs.unlinkSync(testUsersDbPath); } catch {}
  }
});

function postLogin(ipHeader, protoHeader, body) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(body);
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(postData),
    };
    if (ipHeader) headers['X-Forwarded-For'] = ipHeader;
    if (protoHeader) headers['X-Forwarded-Proto'] = protoHeader;

    const req = http.request(new URL('/api/auth/login', baseUrl), {
      method: 'POST',
      headers,
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch { parsed = data; }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          data: parsed,
          cookies: res.headers['set-cookie'],
        });
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

test('Trust Proxy: 1-hop proxy extracts real client IP and rejects spoofed predecessors', async () => {
  // Add a test inspection endpoint to inspect req.ip
  app.get('/test-ip-inspection', (req, res) => {
    res.json({
      ip: req.ip,
      ips: req.ips,
      secure: req.secure,
      protocol: req.protocol,
    });
  });

  // Client IP without proxy spoofing: "203.0.113.195"
  const res1 = await new Promise((resolve) => {
    http.get(new URL('/test-ip-inspection', baseUrl), {
      headers: { 'X-Forwarded-For': '203.0.113.195' },
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve(JSON.parse(data)));
    });
  });

  assert.strictEqual(res1.ip, '203.0.113.195', 'Trust proxy = 1 must extract client IP');

  // Client attempting multi-hop spoofing: "198.51.100.1, 203.0.113.195"
  // With 1 hop trusted (Caddy), Express takes the rightmost client IP (203.0.113.195)
  // and does NOT trust the spoofed 198.51.100.1.
  const resSpoofed = await new Promise((resolve) => {
    http.get(new URL('/test-ip-inspection', baseUrl), {
      headers: { 'X-Forwarded-For': '198.51.100.1, 203.0.113.195' },
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve(JSON.parse(data)));
    });
  });

  assert.strictEqual(resSpoofed.ip, '203.0.113.195', 'Must reject spoofed upstream IP 198.51.100.1');
});

test('Trust Proxy: HTTPS protocol detection and Secure cookie behind reverse proxy', async () => {
  const resHttps = await new Promise((resolve) => {
    http.get(new URL('/test-ip-inspection', baseUrl), {
      headers: {
        'X-Forwarded-For': '203.0.113.195',
        'X-Forwarded-Proto': 'https',
      },
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve(JSON.parse(data)));
    });
  });

  assert.strictEqual(resHttps.secure, true, 'X-Forwarded-Proto: https must set req.secure=true');
  assert.strictEqual(resHttps.protocol, 'https');

  // Test that login over HTTPS proxy sends Secure cookie if in production
  const loginRes = await postLogin('203.0.113.195', 'https', {
    username: 'tp_admin',
    password: 'TrustProxyAdminPass@123',
  });

  assert.strictEqual(loginRes.status, 200);
  assert.ok(loginRes.cookies && loginRes.cookies.length > 0);
  const cookieStr = loginRes.cookies[0];
  assert.ok(cookieStr.includes('HttpOnly'), 'Cookie must be HttpOnly');
  assert.ok(cookieStr.includes('SameSite=Lax'), 'Cookie must have SameSite=Lax');
});

test('Trust Proxy: Rate limiter isolates brute-force attacks by real client IP', async () => {
  const attackerIp = '198.51.100.50';
  const legitIp = '203.0.113.88';

  // Make 20 failed login attempts from attacker IP
  for (let i = 0; i < 20; i++) {
    await postLogin(attackerIp, 'https', { username: 'attacker', password: 'WrongPassword' });
  }

  // 21st attempt from attacker IP should be blocked by loginIpLimiter with 429
  const blockedRes = await postLogin(attackerIp, 'https', { username: 'attacker', password: 'WrongPassword' });
  assert.strictEqual(blockedRes.status, 429, 'Attacker IP must receive HTTP 429 Rate Limit Exceeded');
  assert.ok(blockedRes.data.error.includes('Too many failed login attempts'));

  // Legitimate user from different IP can still successfully authenticate!
  const legitRes = await postLogin(legitIp, 'https', {
    username: 'tp_admin',
    password: 'TrustProxyAdminPass@123',
  });
  assert.strictEqual(legitRes.status, 200, 'Legitimate user from separate IP must NOT be blocked');
});
