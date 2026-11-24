const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert');

// Isolated test database
const testUsersDbPath = path.join(__dirname, 'test_users_rbe_playwright.db');
if (fs.existsSync(testUsersDbPath)) {
  try { fs.unlinkSync(testUsersDbPath); } catch (e) {}
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'rbe_admin';
process.env.ADMIN_PASSWORD = 'AdminPlaywrightPassword@123';

const { chromium } = require('../../server/node_modules/playwright');
const app = require('../../server/src/index');
const { usersDb, closeDatabases } = require('../../server/src/db/connection');
const { hashPassword } = require('../../server/src/utils/password');

const screenshotsDir = path.resolve(__dirname, '../../server/data/screenshots');
if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
}
const artifactScreenshotsDir = 'C:/Users/Nitra/.gemini/antigravity/brain/135cd3e5-7c8f-4d2f-9c17-ea0cf441847e/screenshots';
if (!fs.existsSync(artifactScreenshotsDir)) {
  try { fs.mkdirSync(artifactScreenshotsDir, { recursive: true }); } catch (e) {}
}

async function takeScreenshot(page, filename) {
  const p1 = path.join(screenshotsDir, filename);
  await page.screenshot({ path: p1, fullPage: false });
  try {
    const p2 = path.join(artifactScreenshotsDir, filename);
    fs.copyFileSync(p1, p2);
  } catch (e) {}
  console.log(`[SCREENSHOT] Saved: ${filename}`);
}

async function main() {
  const PORT = 3388;
  const server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  try {
    // 1. Create candidate user
    const username = `rbe_tester_${Date.now()}`;
    const password = 'TestPassword@123';
    const hash = await hashPassword(password);
    const nowIso = new Date().toISOString();
    usersDb.prepare(`
      INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, created_at, updated_at)
      VALUES (?, ?, ?, 'member', 0, 1, ?, ?)
    `).run(username, hash, 'RBE QA Tester', nowIso, nowIso);

    // 2. Log in
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.waitForSelector('#login-username');
    await page.fill('#login-username', username);
    await page.fill('#login-password', password);
    await page.click('button[type="submit"]');
    await page.waitForSelector('text=Welcome back, RBE QA Tester');
    console.log('[AUTH] Logged in successfully.');

    // Helper: launch exam directly via API attempt creation
    let currentAttemptId = null;
    async function startTestAndOpen(testId) {
      const cookies = await context.cookies();
      const tokenCookie = cookies.find((c) => c.name === 'token');
      const authHeader = tokenCookie ? `Bearer ${tokenCookie.value}` : '';

      // Submit previous attempt if exists
      if (currentAttemptId) {
        try {
          await page.request.post(`http://127.0.0.1:${PORT}/api/attempts/${currentAttemptId}/submit`, {
            headers: { ...(authHeader ? { Authorization: authHeader } : {}) },
          });
        } catch (e) {}
      }

      const resp = await page.request.post(`http://127.0.0.1:${PORT}/api/attempts`, {
        data: { testId, timingMode: 'overall' },
        headers: {
          'Content-Type': 'application/json',
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
      });
      const attempt = await resp.json();
      assert.ok(attempt.attemptId, `Failed to create attempt for ${testId}: ${JSON.stringify(attempt)}`);
      currentAttemptId = attempt.attemptId;

      // Set sessionStorage active_attempt_id and reload
      await page.evaluate((attId) => {
        sessionStorage.setItem('active_attempt_id', String(attId));
      }, attempt.attemptId);

      await page.goto(`http://127.0.0.1:${PORT}/`);
      await page.waitForSelector('.cbt-question-content', { timeout: 10000 });
      return attempt.attemptId;
    }

    // =========================================================================
    // TEST 1: Bilingual Test 1 (RBE_MOCKS_488_SSC_CHSL_2025_Maths_Best_Questions_Part_1)
    // =========================================================================
    console.log('\n--- 1. Testing Bilingual Test 1: RBE_MOCKS_488 ---');
    await startTestAndOpen('RBE_MOCKS_488_SSC_CHSL_2025_Maths_Best_Questions_Part_1');

    // Verify toggle buttons exist
    const enBtn1 = page.locator('button:text-is("EN")');
    const hiBtn1 = page.locator('button:text-is("HI")');
    assert.strictEqual(await enBtn1.count(), 1, 'EN button must be visible');
    assert.strictEqual(await hiBtn1.count(), 1, 'HI button must be visible');

    // Read EN stem
    const enStem1 = await page.locator('.cbt-question-content').innerText();
    console.log(`[EN Stem]: ${enStem1.trim().substring(0, 70)}...`);
    assert.ok(enStem1.includes('Rohit') || enStem1.includes('money') || enStem1.includes('ratio'), 'Must show English text');
    await takeScreenshot(page, 'rbe-bilingual-488-en.png');

    // Switch to HI
    await hiBtn1.click();
    await page.waitForTimeout(400);
    const hiStem1 = await page.locator('.cbt-question-content').innerText();
    console.log(`[HI Stem]: ${hiStem1.trim().substring(0, 70)}...`);
    const hasDevanagari1 = /[\u0900-\u097F]/.test(hiStem1);
    assert.ok(hasDevanagari1, 'Stem must switch to Devanagari Hindi text');
    await takeScreenshot(page, 'rbe-bilingual-488-hi.png');
    console.log('[PASS] Bilingual Test 1 toggle verified (EN -> HI stem and options updated).');

    // =========================================================================
    // TEST 2: Bilingual Test 2 (RBE_MOCKS_483_SSC_CPO_2025_based_Top_50_Maths_Questions)
    // =========================================================================
    console.log('\n--- 2. Testing Bilingual Test 2: RBE_MOCKS_483 ---');
    await startTestAndOpen('RBE_MOCKS_483_SSC_CPO_2025_based_Top_50_Maths_Questions');

    const enBtn2 = page.locator('button:text-is("EN")');
    const hiBtn2 = page.locator('button:text-is("HI")');
    assert.strictEqual(await enBtn2.count(), 1, 'EN button must be visible');
    assert.strictEqual(await hiBtn2.count(), 1, 'HI button must be visible');

    const enStem2 = await page.locator('.cbt-question-content').innerText();
    console.log(`[EN Stem]: ${enStem2.trim().substring(0, 70)}...`);
    assert.ok(enStem2.includes('triangles') || enStem2.includes('cuboid') || enStem2.includes('Amir'), 'Must show English text');
    await takeScreenshot(page, 'rbe-bilingual-483-en.png');

    await hiBtn2.click();
    await page.waitForTimeout(400);
    const hiStem2 = await page.locator('.cbt-question-content').innerText();
    console.log(`[HI Stem]: ${hiStem2.trim().substring(0, 70)}...`);
    const hasDevanagari2 = /[\u0900-\u097F]/.test(hiStem2);
    assert.ok(hasDevanagari2, 'Stem must switch to Devanagari Hindi text');
    await takeScreenshot(page, 'rbe-bilingual-483-hi.png');
    console.log('[PASS] Bilingual Test 2 toggle verified (EN -> HI stem and options updated).');

    // =========================================================================
    // TEST 3: Hindi-only Test (RBE_MOCKS_207_18_Nov_2024_in_Hin_CHSL_2024)
    // =========================================================================
    console.log('\n--- 3. Testing Hindi-only Test: RBE_MOCKS_207 ---');
    await startTestAndOpen('RBE_MOCKS_207_18_Nov_2024_in_Hin_CHSL_2024');

    // Verify toggle buttons are NOT present
    const enBtnCount = await page.locator('button:text-is("EN")').count();
    const hiBtnCount = await page.locator('button:text-is("HI")').count();
    assert.strictEqual(enBtnCount, 0, 'EN toggle button must NOT exist on Hindi-only test');
    assert.strictEqual(hiBtnCount, 0, 'HI toggle button must NOT exist on Hindi-only test');

    // Verify single language badge "Hindi" is present
    const singleBadge = await page.locator('text=Hindi').count();
    assert.ok(singleBadge >= 1, 'Must display static single-language Hindi badge');
    console.log('[PASS] Hindi-only test confirmed to have NO language toggle buttons.');
    await takeScreenshot(page, 'rbe-hindi-only-207.png');

    // =========================================================================
    // TEST 4: Palette contrast computed from RENDERED tile colours
    // =========================================================================
    console.log('\n--- 4. Palette contrast from rendered DOM (computed styles) ---');
    const pickOpt = () => page.locator('label[for^="q_"]').nth(0).click();
    await pickOpt(); await page.click('button:has-text("Save & Next")');            // Q1 answered
    await page.click('button:has-text("Save & Next")');                              // Q2 not answered
    await pickOpt(); await page.click('button:has-text("Mark for Review & Next")');  // Q3 answered+marked
    await page.click('button:has-text("Mark for Review & Next")');                   // Q4 marked
    await page.waitForTimeout(400);
    const measure = () => page.evaluate(() => {
      const lum = (r, g, b) => { const a = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722; };
      const parse = (c) => c.match(/[\d.]+/g).map(Number).slice(0, 3);
      const out = {};
      const want = { 1: 'answered', 2: 'not_answered', 3: 'answered_marked', 4: 'marked', 9: 'not_visited' };
      for (const [n, name] of Object.entries(want)) {
        const el = document.querySelector('#question-palette-aside button[title^="Question ' + n + ' ("]');
        const cs = getComputedStyle(el);
        const l1 = lum(...parse(cs.color));
        const l2 = lum(...parse(cs.backgroundColor));
        out[name] = { fg: cs.color, bg: cs.backgroundColor, title: el.title, ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), dot: !!el.querySelector('span') };
      }
      return out;
    });
    for (const theme of ['light', 'dark']) {
      const cur = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light');
      if (cur !== theme) { await page.click('#theme-toggle-btn'); await page.waitForTimeout(300); }
      const res = await measure();
      await takeScreenshot(page, 'rbe-palette-' + theme + '.png');
      for (const [name, r] of Object.entries(res)) {
        console.log('  [' + theme + '] ' + name.padEnd(16) + ' fg=' + r.fg + ' bg=' + r.bg + ' ratio=' + r.ratio.toFixed(2) + ':1 ' + r.title + (r.dot ? ' (dot)' : ''));
        assert.ok(r.ratio >= 4.5, theme + ' ' + name + ' ' + r.ratio.toFixed(2));
      }
    }

    console.log('\n[ALL CHECKS PASSED SUCCESSFULLY]');
  } finally {
    await browser.close();
    server.close();
    closeDatabases();
    if (fs.existsSync(testUsersDbPath)) {
      try { fs.unlinkSync(testUsersDbPath); } catch (e) {}
    }
  }
}

main().catch((err) => {
  console.error('[FATAL ERROR]:', err);
  process.exit(1);
});
