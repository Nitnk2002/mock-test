#!/usr/bin/env node
/**
 * scripts/load_test.js
 * 7-User Concurrent Simulation & Benchmark for SSC Mock-Test Platform
 *
 * Simulates:
 *   - 7 concurrent candidate logins
 *   - Starting test attempts
 *   - Continuous debounced autosave operations (~every 5s)
 *   - Final submission and scoring
 *   - Viewing scorecard results and analytics leaderboards
 *
 * Usage:
 *   node scripts/load_test.js [target_url] [--duration <seconds>] [--test-id <id>]
 *
 * Example:
 *   node scripts/load_test.js http://127.0.0.1:3000 --duration 60
 *   node scripts/load_test.js https://mocktest.example.com --duration 300
 */

const http = require('http');
const https = require('https');
const { URL } = require('url');

// CLI Arguments
const args = process.argv.slice(2);
let baseUrl = 'http://127.0.0.1:3000';
let durationSeconds = 300; // 5 minutes default
let sampleTestId = 'OLIVEBOARD_100_CGL_Tier-2_Mock14';

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--duration' && args[i + 1]) {
    durationSeconds = parseInt(args[i + 1], 10);
    i++;
  } else if (args[i] === '--quick') {
    durationSeconds = 15;
  } else if (args[i] === '--test-id' && args[i + 1]) {
    sampleTestId = args[i + 1];
    i++;
  } else if (!args[i].startsWith('--')) {
    baseUrl = args[i];
  }
}

console.log('===============================================================');
console.log('       SSC MOCK-TEST PLATFORM: 7-USER LOAD TEST SUITE          ');
console.log('===============================================================');
console.log(` Target Server:    ${baseUrl}`);
console.log(` Test Duration:    ${durationSeconds} seconds (${(durationSeconds / 60).toFixed(1)} min)`);
console.log(` Concurrent Users: 7 candidates`);
console.log(` Target Mock Test: ${sampleTestId}`);
console.log('===============================================================\n');

function request(urlPath, options = {}) {
  return new Promise((resolve) => {
    const start = performance.now();
    const url = new URL(urlPath, baseUrl);
    const client = url.protocol === 'https:' ? https : http;

    const reqOptions = {
      method: options.method || 'GET',
      headers: {
        ...(options.headers || {}),
      },
      timeout: 15000,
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
      resolve({ status: 0, duration, error: 'Request Timeout (15s)' });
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

async function simulateCandidate(userIndex) {
  const username = `candidate_${userIndex}`;
  const password = `CandidatePass@${userIndex}123`;
  const latencies = {
    login: [],
    start: [],
    autosave: [],
    submit: [],
    result: [],
    analytics: [],
  };
  let errorCount = 0;
  let autosaveCount = 0;

  // 1. Login
  const loginRes = await request('/api/auth/login', {
    method: 'POST',
    body: { username, password },
  });

  if (loginRes.status !== 200 || !loginRes.cookies) {
    console.error(`[Candidate ${userIndex}] Login failed (HTTP ${loginRes.status}):`, loginRes.data?.error || loginRes.error);
    return { userIndex, success: false, error: 'Login failed', latencies, autosaveCount, errorCount: 1 };
  }
  latencies.login.push(loginRes.duration);
  const cookie = loginRes.cookies[0].split(';')[0];

  // 2. Start or Resume Attempt
  const startRes = await request('/api/attempts', {
    method: 'POST',
    cookie,
    body: { testId: sampleTestId },
  });

  if (startRes.status !== 200 && startRes.status !== 201) {
    console.error(`[Candidate ${userIndex}] Start attempt failed (HTTP ${startRes.status}):`, startRes.data?.error || startRes.error);
    return { userIndex, success: false, error: 'Start attempt failed', latencies, autosaveCount, errorCount: 1 };
  }
  latencies.start.push(startRes.duration);
  const attemptId = startRes.data.attempt?.id;

  // Fetch question bundle
  await request(`/api/attempts/${attemptId}/questions`, { cookie });

  // 3. Continuous Autosave Loop (~every 5 seconds)
  const endTime = Date.now() + durationSeconds * 1000;
  let seq = 1;
  let questionIdx = 0;

  while (Date.now() < endTime) {
    questionIdx = (questionIdx + 1) % 50;
    const chosenOption = (questionIdx % 4) + 1;
    const status = questionIdx % 5 === 0 ? 'marked' : 'answered';

    const saveRes = await request(`/api/attempts/${attemptId}/responses`, {
      method: 'PUT',
      cookie,
      body: {
        seq: seq++,
        responses: [{
          question_index: questionIdx,
          chosen_option: chosenOption,
          status,
          time_spent_delta: 5,
          visit_delta: 1,
        }],
      },
    });

    if (saveRes.status === 200) {
      latencies.autosave.push(saveRes.duration);
      autosaveCount++;
    } else {
      errorCount++;
    }

    // Debounce wait 5s (or shorter for quick mode)
    const sleepMs = durationSeconds <= 20 ? 1000 : 5000;
    await new Promise((r) => setTimeout(r, sleepMs));
  }

  // 4. Submit Attempt
  const submitRes = await request(`/api/attempts/${attemptId}/submit`, {
    method: 'POST',
    cookie,
  });
  if (submitRes.status === 200) {
    latencies.submit.push(submitRes.duration);
  } else {
    errorCount++;
  }

  // 5. View Scorecard Result
  const resultRes = await request(`/api/attempts/${attemptId}/result`, { cookie });
  if (resultRes.status === 200) {
    latencies.result.push(resultRes.duration);
  } else {
    errorCount++;
  }

  // 6. View Analytics & Leaderboards
  const [anMe, anBoard, anComp] = await Promise.all([
    request('/api/analytics/me', { cookie }),
    request('/api/analytics/leaderboard', { cookie }),
    request('/api/analytics/me-vs-group', { cookie }),
  ]);
  latencies.analytics.push(anMe.duration, anBoard.duration, anComp.duration);

  return {
    userIndex,
    success: errorCount === 0,
    latencies,
    autosaveCount,
    errorCount,
  };
}

async function run() {
  console.log(`Starting 7 concurrent candidate sessions for ${durationSeconds}s...\n`);
  const startTime = Date.now();

  const userPromises = [];
  for (let u = 1; u <= 7; u++) {
    userPromises.push(simulateCandidate(u));
  }

  const results = await Promise.all(userPromises);
  const totalDuration = ((Date.now() - startTime) / 1000).toFixed(1);

  // Aggregate stats
  const allAutosaves = [];
  const allAnalytics = [];
  let totalErrors = 0;
  let totalSaves = 0;

  for (const r of results) {
    allAutosaves.push(...r.latencies.autosave);
    allAnalytics.push(...r.latencies.analytics);
    totalErrors += r.errorCount;
    totalSaves += r.autosaveCount;
  }

  const autoStats = computePercentiles(allAutosaves);
  const anaStats = computePercentiles(allAnalytics);

  console.log('\n===============================================================');
  console.log('                   LOAD TEST EXECUTION REPORT                  ');
  console.log('===============================================================');
  console.log(` Elapsed Time:        ${totalDuration} s`);
  console.log(` Total Autosaves:     ${totalSaves} calls`);
  console.log(` Total Errors:        ${totalErrors}`);
  console.log(` Success Rate:        ${totalSaves > 0 ? (((totalSaves - totalErrors) / totalSaves) * 100).toFixed(2) : 100}%`);
  console.log('---------------------------------------------------------------');
  console.log(' AUTOSAVE LATENCY DISTRIBUTION:');
  console.log(`   - Min:             ${autoStats.min.toFixed(2)} ms`);
  console.log(`   - Average:         ${autoStats.avg.toFixed(2)} ms`);
  console.log(`   - Median (p50):    ${autoStats.p50.toFixed(2)} ms`);
  console.log(`   - 90th % (p90):    ${autoStats.p90.toFixed(2)} ms`);
  console.log(`   - 95th % (p95):    ${autoStats.p95.toFixed(2)} ms`);
  console.log(`   - 99th % (p99):    ${autoStats.p99.toFixed(2)} ms`);
  console.log(`   - Max:             ${autoStats.max.toFixed(2)} ms`);
  console.log('---------------------------------------------------------------');
  console.log(' ANALYTICS & LEADERBOARD LATENCY:');
  console.log(`   - Median (p50):    ${anaStats.p50.toFixed(2)} ms`);
  console.log(`   - 95th % (p95):    ${anaStats.p95.toFixed(2)} ms`);
  console.log(`   - Max:             ${anaStats.max.toFixed(2)} ms`);
  console.log('===============================================================\n');

  if (totalErrors > 0) {
    process.exit(1);
  }
}

if (require.main === module) {
  run().catch((e) => {
    console.error('Fatal load test failure:', e);
    process.exit(1);
  });
}
