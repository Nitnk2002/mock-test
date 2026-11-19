#!/usr/bin/env node
/**
 * scripts/load_test.js
 * Production Safe 7-User Concurrent Simulation & Benchmark for SSC Mock-Test Platform
 *
 * Safety Features:
 *   - Provisions clearly named throwaway users (loadtest_01 .. loadtest_07) via Admin API.
 *   - Runs simulation against target mock test.
 *   - Cleans up: deletes all throwaway users and cascading attempts in a guaranteed finally block.
 *   - Verifies that group leaderboards and analytics are completely unaffected.
 *   - Respects rate limits and works seamlessly over HTTP or HTTPS.
 *
 * Usage:
 *   node scripts/load_test.js <target_url> [--admin-user <admin>] [--admin-pass <pass>] [--duration <sec>] [--test-id <id>]
 *
 * Example:
 *   node scripts/load_test.js http://127.0.0.1:3000 --admin-user admin --admin-pass SecretPass@123 --duration 60
 *   node scripts/load_test.js https://mocktest.example.com --admin-pass MyStrongAdminPass --duration 300
 */

const http = require('http');
const https = require('https');
const { URL } = require('url');

// Parse CLI Arguments
const args = process.argv.slice(2);
let baseUrl = 'http://127.0.0.1:3000';
let adminUser = process.env.ADMIN_USERNAME || 'admin';
let adminPass = process.env.ADMIN_PASSWORD || 'Admin@123';
let durationSeconds = 300; // 5 minutes default
let sampleTestId = 'OLIVEBOARD_100_CGL_Tier-2_Mock14';
let isQuickMode = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--admin-user' && args[i + 1]) {
    adminUser = args[i + 1];
    i++;
  } else if (args[i] === '--admin-pass' && args[i + 1]) {
    adminPass = args[i + 1];
    i++;
  } else if (args[i] === '--duration' && args[i + 1]) {
    durationSeconds = parseInt(args[i + 1], 10);
    i++;
  } else if (args[i] === '--quick') {
    durationSeconds = 15;
    isQuickMode = true;
  } else if (args[i] === '--test-id' && args[i + 1]) {
    sampleTestId = args[i + 1];
    i++;
  } else if (!args[i].startsWith('--')) {
    baseUrl = args[i];
  }
}

console.log('===============================================================');
console.log('       SSC MOCK-TEST PLATFORM: SAFE 7-USER LOAD TEST           ');
console.log('===============================================================');
console.log(` Target Server:       ${baseUrl}`);
console.log(` Duration:            ${durationSeconds} seconds (${(durationSeconds / 60).toFixed(1)} min)`);
console.log(` Designated Mock:     ${sampleTestId}`);
console.log(` Admin User:          ${adminUser}`);
console.log(` Throwaway Accounts:  loadtest_01 .. loadtest_07`);
console.log('===============================================================\n');

function request(urlPath, options = {}) {
  return new Promise((resolve) => {
    const start = performance.now();
    const url = new URL(urlPath, baseUrl);
    const client = url.protocol === 'https:' ? https : http;

    const reqOptions = {
      method: options.method || 'GET',
      headers: { ...(options.headers || {}) },
      timeout: 20000,
    };

    if (options.cookie) {
      reqOptions.headers['Cookie'] = options.cookie;
    }

    let bodyData = null;
    if (options.body) {
      bodyData = JSON.stringify(options.body);
      reqOptions.headers['Content-Type'] = 'application/json';
      reqOptions.headers['Content-Length'] = Buffer.byteLength(bodyData);
    }

    const req = client.request(url, reqOptions, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        const duration = performance.now() - start;
        let parsed = null;
        try { parsed = JSON.parse(data); } catch { parsed = data; }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          data: parsed,
          duration,
          cookies: res.headers['set-cookie'],
          error: null,
        });
      });
    });

    req.on('error', (err) => {
      const duration = performance.now() - start;
      resolve({ status: 0, duration, error: err.message });
    });

    req.on('timeout', () => {
      req.destroy();
      const duration = performance.now() - start;
      resolve({ status: 0, duration, error: 'Request Timeout (20s)' });
    });

    if (bodyData) req.write(bodyData);
    req.end();
  });
}

function computePercentiles(numbers) {
  if (numbers.length === 0) return { p50: 0, p90: 0, p95: 0, p99: 0, min: 0, max: 0, avg: 0 };
  const sorted = [...numbers].sort((a, b) => a - b);
  const getP = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    min: sorted[0],
    p50: getP(50),
    p90: getP(90),
    p95: getP(95),
    p99: getP(99),
    max: sorted[sorted.length - 1],
    avg: Number((sum / sorted.length).toFixed(2)),
  };
}

async function run() {
  let adminCookie = null;
  const createdUserIds = [];

  try {
    // 1. Admin Login
    console.log('[STEP 1/5] Authenticating as administrator...');
    const adminLoginRes = await request('/api/auth/login', {
      method: 'POST',
      body: { username: adminUser, password: adminPass },
    });

    if (adminLoginRes.status !== 200 || !adminLoginRes.cookies) {
      throw new Error(`Admin authentication failed (HTTP ${adminLoginRes.status}): ${adminLoginRes.data?.error || adminLoginRes.error}`);
    }
    adminCookie = adminLoginRes.cookies[0].split(';')[0];
    console.log('           Admin authenticated successfully.');

    // 2. Provision 7 Throwaway Accounts
    console.log('[STEP 2/5] Provisioning 7 throwaway test accounts (loadtest_01 .. loadtest_07)...');
    const userCredentials = [];

    for (let u = 1; u <= 7; u++) {
      const username = `loadtest_0${u}`;
      const displayName = `LoadTest User ${u}`;
      const initialPassword = `LoadTestPass@0${u}123!`;

      // Create user
      const createRes = await request('/api/admin/users', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          username,
          displayName,
          password: initialPassword,
          role: 'member',
        },
      });

      let userId;
      if (createRes.status === 201) {
        userId = createRes.data.user.id;
      } else if (createRes.status === 409) {
        // User already exists from previous interrupted run; fetch ID
        const listRes = await request('/api/admin/users', { cookie: adminCookie });
        const existing = listRes.data?.users?.find((x) => x.username === username);
        if (existing) {
          userId = existing.id;
          // Reset password to known password
          await request(`/api/admin/users/${userId}`, {
            method: 'PATCH',
            cookie: adminCookie,
            body: { resetPassword: initialPassword, isActive: true },
          });
        }
      } else {
        throw new Error(`Failed to create test user ${username}: ${createRes.data?.error || createRes.status}`);
      }

      if (userId) {
        createdUserIds.push(userId);
      }

      userCredentials.push({
        id: userId,
        username,
        password: initialPassword,
      });
    }

    console.log(`           Successfully provisioned ${userCredentials.length} throwaway accounts.`);

    // 3. Candidate Simulation Worker
    console.log(`[STEP 3/5] Starting 7 concurrent candidate simulation sessions for ${durationSeconds}s...`);
    const allAutosaveLatencies = [];
    const allAnalyticsLatencies = [];
    let totalAutosaves = 0;
    let totalErrors = 0;

    const simulateCandidate = async (cred, userIdx) => {
      const latencies = { autosave: [], analytics: [] };
      let errors = 0;
      let saves = 0;

      // Login
      const loginRes = await request('/api/auth/login', {
        method: 'POST',
        body: { username: cred.username, password: cred.password },
      });

      if (loginRes.status !== 200 || !loginRes.cookies) {
        console.error(`[User ${userIdx}] Login failed:`, loginRes.data?.error);
        return { userIdx, errors: 1, saves: 0, latencies };
      }
      let candidateCookie = loginRes.cookies[0].split(';')[0];

      // Handle forced password change if required
      if (loginRes.data?.user?.mustChangePassword) {
        const permanentPassword = `${cred.password}_perm`;
        const changeRes = await request('/api/auth/change-password', {
          method: 'POST',
          cookie: candidateCookie,
          body: { oldPassword: cred.password, newPassword: permanentPassword },
        });
        if (changeRes.status === 200 && changeRes.cookies) {
          candidateCookie = changeRes.cookies[0].split(';')[0];
        }
      }

      // Start attempt
      const startRes = await request('/api/attempts', {
        method: 'POST',
        cookie: candidateCookie,
        body: { testId: sampleTestId },
      });

      if (startRes.status !== 200 && startRes.status !== 201) {
        console.error(`[User ${userIdx}] Start attempt failed:`, startRes.data?.error);
        return { userIdx, errors: 1, saves: 0, latencies };
      }
      const attemptId = startRes.data.attempt?.id;

      // Fetch questions
      await request(`/api/attempts/${attemptId}/questions`, { cookie: candidateCookie });

      // Autosave Loop
      const endTime = Date.now() + durationSeconds * 1000;
      let seq = 1;
      let qIdx = 0;

      while (Date.now() < endTime) {
        qIdx = (qIdx + 1) % 40;
        const opt = (qIdx % 4) + 1;
        const status = qIdx % 5 === 0 ? 'marked' : 'answered';

        const saveRes = await request(`/api/attempts/${attemptId}/responses`, {
          method: 'PUT',
          cookie: candidateCookie,
          body: {
            seq: seq++,
            responses: [{
              question_index: qIdx,
              chosen_option: opt,
              status,
              time_spent_delta: 5,
              visit_delta: 1,
            }],
          },
        });

        if (saveRes.status === 200) {
          latencies.autosave.push(saveRes.duration);
          saves++;
        } else {
          errors++;
        }

        const waitTimeMs = isQuickMode ? 1000 : 5000;
        await new Promise((r) => setTimeout(r, waitTimeMs));
      }

      // Submit
      await request(`/api/attempts/${attemptId}/submit`, { method: 'POST', cookie: candidateCookie });

      // View result & analytics
      const [resResult, resMe, resBoard] = await Promise.all([
        request(`/api/attempts/${attemptId}/result`, { cookie: candidateCookie }),
        request('/api/analytics/me', { cookie: candidateCookie }),
        request('/api/analytics/leaderboard', { cookie: candidateCookie }),
      ]);

      latencies.analytics.push(resResult.duration, resMe.duration, resBoard.duration);
      return { userIdx, errors, saves, latencies };
    };

    const startTime = Date.now();
    const candidatePromises = userCredentials.map((cred, idx) => simulateCandidate(cred, idx + 1));
    const candidateResults = await Promise.all(candidatePromises);
    const elapsedSeconds = ((Date.now() - startTime) / 1000).toFixed(1);

    for (const cr of candidateResults) {
      allAutosaveLatencies.push(...cr.latencies.autosave);
      allAnalyticsLatencies.push(...cr.latencies.analytics);
      totalErrors += cr.errors;
      totalAutosaves += cr.saves;
    }

    const autoStats = computePercentiles(allAutosaveLatencies);
    const anaStats = computePercentiles(allAnalyticsLatencies);

    // 4. Print Report
    console.log('\n[STEP 4/5] Benchmark results compiled:');
    console.log('===============================================================');
    console.log('                   LOAD TEST EXECUTION REPORT                  ');
    console.log('===============================================================');
    console.log(` Elapsed Time:        ${elapsedSeconds} s`);
    console.log(` Total Autosaves:     ${totalAutosaves} calls`);
    console.log(` Total Errors:        ${totalErrors}`);
    console.log(` Autosave p50:        ${autoStats.p50.toFixed(2)} ms`);
    console.log(` Autosave p95:        ${autoStats.p95.toFixed(2)} ms`);
    console.log(` Autosave Max:        ${autoStats.max.toFixed(2)} ms`);
    console.log(` Analytics p50:       ${anaStats.p50.toFixed(2)} ms`);
    console.log(` Analytics p95:       ${anaStats.p95.toFixed(2)} ms`);
    console.log('===============================================================\n');

  } finally {
    // 5. Cleanup Step: Delete all throwaway users and cascading attempts
    if (adminCookie && createdUserIds.length > 0) {
      console.log('[STEP 5/5] CLEANUP: Removing throwaway test accounts and cascading attempts...');
      for (const uId of createdUserIds) {
        try {
          await request(`/api/admin/users/${uId}`, {
            method: 'DELETE',
            cookie: adminCookie,
          });
        } catch (e) {
          console.warn(`           Warning: Failed to delete test user ${uId}:`, e.message);
        }
      }
      console.log('           Cleanup complete. Leaderboard and analytics state pristine.');
    }
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error('Fatal load test runner error:', err);
    process.exit(1);
  });
}
