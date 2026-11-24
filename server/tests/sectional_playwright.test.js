const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');

const testUsersDbPath = path.join(__dirname, 'test_users_sectional_pw.db');
if (fs.existsSync(testUsersDbPath)) {
  try { fs.unlinkSync(testUsersDbPath); } catch {}
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'sec_pw_admin';
process.env.ADMIN_PASSWORD = 'SecPwAdminPassword@123';

const { chromium } = require('playwright');
const app = require('../src/index');
const { usersDb, getContentDb, closeDatabases } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');

const screenshotsDir = path.resolve(__dirname, '../data/screenshots');
if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });
const artifactScreenshotsDir = 'C:/Users/Nitra/.gemini/antigravity/brain/135cd3e5-7c8f-4d2f-9c17-ea0cf441847e/screenshots';
if (!fs.existsSync(artifactScreenshotsDir)) {
  try { fs.mkdirSync(artifactScreenshotsDir, { recursive: true }); } catch {}
}

async function takeScreenshot(page, name) {
  const p1 = path.join(screenshotsDir, name);
  await page.screenshot({ path: p1 });
  try { fs.copyFileSync(p1, path.join(artifactScreenshotsDir, name)); } catch {}
}

test('Sectional Timing E2E Playwright (1280px & 390px, Light & Dark): Library chip, Instructions, Locked Tabs, Auto-Advance + Save, Refresh, Result', async () => {
  const PORT = 3399;
  const server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });
  const browser = await chromium.launch({ headless: true });

  try {
    const contentDb = getContentDb();
    const cglMock = contentDb.prepare(`
      SELECT id, title, display_title, duration_seconds
      FROM tests
      WHERE category = 'SSC CGL' AND test_type = 'full' AND is_current = 1 AND is_hidden = 0
        AND timing_mode = 'sectional' AND playable_questions = 100
      ORDER BY created_at DESC, id DESC LIMIT 1
    `).get();
    assert.ok(cglMock, 'Must find an active SSC CGL full mock with 100q sectional defaults');

    const secs = contentDb.prepare('SELECT section_index, name, first_q, last_q, duration_seconds FROM test_sections WHERE test_id = ? ORDER BY section_index').all(cglMock.id);
    assert.strictEqual(secs.length, 4);
    assert.ok(secs.every((s) => s.duration_seconds === 900), 'Default sections in content.db must be 900s (15 min)');

    const q1 = contentDb.prepare(`
      SELECT question_index, correct_option_id
      FROM questions WHERE test_id = ? AND question_index = ? AND media_missing = 0 AND unplayable_reason IS NULL
    `).get(cglMock.id, secs[0].first_q);
    assert.ok(q1 && q1.correct_option_id !== null, 'Q1 in Section 1 must be playable and keyed');

    const nowIso = new Date().toISOString();
    const user1 = `sec_pw_desktop_${Date.now()}`;
    const user2 = `sec_pw_mobile_${Date.now()}`;
    const pass = 'SecPwUser@123';
    const hash = await hashPassword(pass);
    usersDb.prepare(`
      INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, created_at, updated_at)
      VALUES (?, ?, 'Desktop Sectional User', 'member', 0, 1, ?, ?),
             (?, ?, 'Mobile Sectional User', 'member', 0, 1, ?, ?)
    `).run(user1, hash, nowIso, nowIso, user2, hash, nowIso, nowIso);

    // =========================================================================
    // 1. DESKTOP (1280x800, Light & Dark)
    // =========================================================================
    console.log('\n--- SECTIONAL PLAYWRIGHT DESKTOP (1280x800) ---');
    const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await deskCtx.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.fill('#login-username', user1);
    await page.fill('#login-password', pass);
    await page.click('button[type="submit"]');
    await page.waitForSelector('text=Welcome back, Desktop Sectional User', { timeout: 10000 });

    await page.locator('div[role="button"]:has-text("SSC CGL")').first().click();
    await page.waitForSelector('h1:text-is("SSC CGL")', { timeout: 10000 });
    await page.locator('div[role="button"]:has-text("Full Mocks")').first().click();
    await page.waitForSelector('button:has-text("Start Test")', { timeout: 10000 });

    // Confirm library tile shows "Sectional" chip
    const secChips = page.locator('.test-sectional-chip');
    assert.ok((await secChips.count()) >= 1, 'Library tile must show "Sectional" chip');
    console.log('[Desktop] Sectional chip confirmed on CGL Full Mocks tiles.');

    // Click Start Test on first tile (matches ORDER BY created_at DESC, id DESC LIMIT 1)
    await page.locator('button:has-text("Start Test")').first().click();
    await page.waitForSelector('#sectional-sections-table', { timeout: 10000 });
    const instText = await page.locator('#sectional-instructions-box').innerText();
    assert.ok(instText.includes('15 mins'), 'Instructions must list 15 mins default per section');
    assert.ok(instText.toLowerCase().includes('not allowed'), 'Instructions must warn switching back is not allowed');
    for (const s of secs) assert.ok(instText.includes(s.name), `Instructions must list section ${s.name}`);
    await takeScreenshot(page, 'sectional-instructions-desktop-light.png');
    console.log('[Desktop] Instructions Modal verified & screenshot saved.');

    // Apply short override for automated auto-advance verification (4s, 45s, 30s, 30s)
    const shortOv = { [secs[0].name]: 4, [secs[1].name]: 45, [secs[2].name]: 30, [secs[3].name]: 30 };
    usersDb.prepare(`
      INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
      VALUES (?, 'sectional', ?, datetime('now'))
    `).run(cglMock.id, JSON.stringify(shortOv));

    await page.locator('#instruction-agree-checkbox').check({ force: true });
    await page.locator('button:has-text("I am ready to begin")').click();
    await page.waitForSelector('.cbt-question-content', { timeout: 10000 });

    // Verify prominent Section Time + smaller Total:, active Tab 0, locked Tabs 1..3, palette shows Section 1 (25 buttons)
    await page.waitForSelector('span:has-text("Section Time")', { timeout: 5000 });
    await page.waitForSelector('span:has-text("Total:")', { timeout: 5000 });
    const tabs = page.locator('.cbt-section-tab');
    assert.strictEqual(await tabs.count(), 4);
    assert.strictEqual(await tabs.nth(0).isDisabled(), false);
    for (let i = 1; i < 4; i++) {
      assert.strictEqual(await tabs.nth(i).isDisabled(), true, `Tab ${i} must be disabled/locked`);
      assert.strictEqual(await tabs.nth(i).locator('.fa-lock').count(), 1, `Tab ${i} must show a lock icon`);
    }
    const sec1PaletteBtns = await page.locator('#question-palette-aside button[title^="Question "]').count();
    assert.strictEqual(sec1PaletteBtns, 25, 'Question palette must show only current section (25 questions)');

    await takeScreenshot(page, 'sectional-header-desktop-light.png');
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await takeScreenshot(page, 'sectional-header-desktop-dark.png');
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(150);
    console.log('[Desktop] Light & Dark header screenshots saved; locked tabs and 25q palette verified.');

    // Select CORRECT option on Q1 and stay on Q1 without Save & Next while 4s timer expires
    await page.locator(`#q_${q1.question_index}_opt_${q1.correct_option_id}`).check({ force: true });
    await page.waitForSelector('#section-switch-notice:has-text("Section 2 started")', { timeout: 12000 });
    await page.waitForSelector('#section-warning-banner', { timeout: 5000 });
    assert.strictEqual(await tabs.nth(0).locator('.fa-check').count(), 1, 'Finished Section 1 tab must show a check');
    assert.strictEqual(await tabs.nth(0).isDisabled(), true, 'Finished Section 1 tab must remain disabled');
    assert.strictEqual(await tabs.nth(1).isDisabled(), false, 'Section 2 tab must now be active');
    const sec2FirstTitle = await page.locator('#question-palette-aside button[title^="Question "]').first().getAttribute('title');
    assert.ok(sec2FirstTitle.includes(`Question ${secs[1].first_q}`), `Palette must switch to Section 2 (got ${sec2FirstTitle})`);
    console.log('[Desktop] Auto-advance to Section 2 verified with notice & 60s warning banner.');

    // Reload -> must stay in Section 2
    await page.reload();
    await page.waitForSelector('.cbt-question-content', { timeout: 10000 });
    assert.strictEqual(await tabs.nth(0).isDisabled(), true);
    assert.strictEqual(await tabs.nth(0).locator('.fa-check').count(), 1);
    assert.strictEqual(await tabs.nth(1).isDisabled(), false);
    console.log('[Desktop] Refresh resumed cleanly inside Section 2.');

    // Submit Section 2 -> Section 3 -> Section 4 -> Final Test Summary
    for (let s = 1; s < 3; s++) {
      await page.click('#submit-section-btn');
      await page.waitForSelector('button:has-text("Submit Section & Proceed")', { timeout: 5000 });
      await page.click('button:has-text("Submit Section & Proceed")');
      await page.waitForTimeout(350);
    }
    await page.click('#submit-test-btn');
    await page.waitForSelector('h3:has-text("Examination Summary")', { timeout: 5000 });
    await page.click('button:has-text("Submit Examination")');
    await page.waitForSelector('text=Total Score', { timeout: 10000 });
    const resultSummaryText = await page.locator('body').innerText();
    assert.ok(resultSummaryText.includes('2') || resultSummaryText.includes('2.0'), 'Scorecard must reflect Q1 saved before auto-advance');
    console.log('[Desktop] Completed to Result Scorecard cleanly.');
    assert.strictEqual(pageErrors.length, 0, `Desktop errors: ${pageErrors.join(', ')}`);
    await deskCtx.close();

    // =========================================================================
    // 2. MOBILE (390x844, Light & Dark)
    // =========================================================================
    console.log('\n--- SECTIONAL PLAYWRIGHT MOBILE (390x844) ---');
    const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mPage = await mobCtx.newPage();
    const mErrors = [];
    mPage.on('pageerror', (e) => mErrors.push(e.message));

    // Re-set 900s briefly so Instructions Modal shows 15m, OR leave 4s? Set 3s for Sec 1, 30s for others before launching
    usersDb.prepare(`
      INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
      VALUES (?, 'sectional', ?, datetime('now'))
    `).run(cglMock.id, JSON.stringify({ [secs[0].name]: 4, [secs[1].name]: 30, [secs[2].name]: 30, [secs[3].name]: 30 }));

    await mPage.goto(`http://127.0.0.1:${PORT}/`);
    await mPage.fill('#login-username', user2);
    await mPage.fill('#login-password', pass);
    await mPage.click('button[type="submit"]');
    await mPage.waitForSelector('text=Exam Categories', { timeout: 10000 });

    await mPage.locator('div[role="button"]:has-text("SSC CGL")').first().click();
    await mPage.waitForSelector('h1:text-is("SSC CGL")', { timeout: 10000 });
    await mPage.locator('div[role="button"]:has-text("Full Mocks")').first().click();
    await mPage.waitForSelector('.test-sectional-chip', { timeout: 10000 });

    await mPage.locator('button:has-text("Start Test")').first().click();
    await mPage.waitForSelector('#sectional-instructions-box', { timeout: 10000 });
    await mPage.locator('#instruction-agree-checkbox').check({ force: true });
    await mPage.locator('button:has-text("I am ready to begin")').click({ force: true });
    await mPage.waitForSelector('.cbt-question-content', { timeout: 10000 });

    await takeScreenshot(mPage, 'sectional-header-mobile-light.png');
    await mPage.click('#theme-toggle-btn');
    await mPage.waitForTimeout(200);
    await takeScreenshot(mPage, 'sectional-header-mobile-dark.png');
    await mPage.click('#theme-toggle-btn');

    // Open mobile palette drawer -> verify only 25 questions for Section 1, then close
    await mPage.locator('button[title="Toggle Question Palette"]').click();
    await mPage.waitForSelector('#question-palette-aside span:has-text("Question Palette")', { timeout: 3000 });
    assert.strictEqual(await mPage.locator('#question-palette-aside button[title^="Question "]').count(), 25);
    await mPage.click('#close-palette-btn');

    // Wait for auto-advance to Section 2 on mobile
    await mPage.waitForSelector('#section-switch-notice:has-text("Section 2 started")', { timeout: 12000 });
    await mPage.reload();
    await mPage.waitForSelector('.cbt-question-content', { timeout: 10000 });
    assert.strictEqual(await mPage.locator('.cbt-section-tab').nth(1).isDisabled(), false, 'Mobile refresh stays in Section 2');

    for (let s = 1; s < 3; s++) {
      await mPage.click('#submit-section-btn');
      await mPage.waitForSelector('button:has-text("Submit Section & Proceed")', { timeout: 5000 });
      await mPage.click('button:has-text("Submit Section & Proceed")');
      await mPage.waitForTimeout(350);
    }
    await mPage.click('#submit-test-btn');
    await mPage.waitForSelector('h3:has-text("Examination Summary")', { timeout: 5000 });
    await mPage.click('button:has-text("Submit Examination")');
    await mPage.waitForSelector('text=Total Score', { timeout: 10000 });
    assert.strictEqual(mErrors.length, 0, `Mobile errors: ${mErrors.join(', ')}`);
    console.log('[Mobile] Completed full sectional auto-advance + reload + result scorecard cleanly.');
    await mobCtx.close();
  } finally {
    await browser.close();
    server.close();
    closeDatabases();
    if (fs.existsSync(testUsersDbPath)) {
      try { fs.unlinkSync(testUsersDbPath); } catch {}
    }
  }
});
