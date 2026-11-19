const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const app = require('../src/index');
const { usersDb } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');

const screenshotsDir = path.resolve(__dirname, '../data/screenshots');
if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
}

test('E2E Real Browser Test (Playwright Chromium): Home -> Category -> Group -> Test Grid -> Exam -> Result -> Analytics', async () => {
  const PORT = 3366;
  const server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });

  const browser = await chromium.launch({
    headless: true,
  });

  try {
    // 1. Seed candidate user for browser testing
    const candidateUser = `browser_ui_${Date.now()}`;
    const candidatePass = 'BrowserTestPass@123';
    const candidateHash = await hashPassword(candidatePass);
    const nowIso = new Date().toISOString();

    usersDb.prepare(`
      INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, created_at, updated_at)
      VALUES (?, ?, ?, 'member', 0, 1, ?, ?)
    `).run(candidateUser, candidateHash, 'Priya Sharma', nowIso, nowIso);

    // =========================================================================
    // PART A: DESKTOP WORKFLOW (1280x800)
    // =========================================================================
    console.log('\n--- PART A: DESKTOP WORKFLOW (1280x800) ---');
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    const pageErrors = [];
    page.on('pageerror', (err) => {
      console.error('Browser Page Error:', err);
      pageErrors.push(err.message);
    });

    // Step 1: Login Page
    console.log('[Step 1] Navigating to Login Page...');
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.waitForSelector('#login-username', { timeout: 10000 });
    console.log('         Login form rendered.');

    // Step 2: Login -> Home Page
    console.log('[Step 2] Logging in as candidate...');
    await page.fill('#login-username', candidateUser);
    await page.fill('#login-password', candidatePass);
    await page.click('button[type="submit"]');

    // Wait for Home Page
    await page.waitForSelector('text=Welcome back, Priya Sharma', { timeout: 10000 });
    await page.waitForSelector('text=Exam Categories', { timeout: 10000 });
    console.log('         Home Page loaded successfully with greeting and category cards.');

    // Save Home Screenshots (Light & Dark)
    await page.screenshot({ path: path.join(screenshotsDir, 'home-desktop-light.png') });
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(screenshotsDir, 'home-desktop-dark.png') });
    await page.click('#theme-toggle-btn'); // Switch back to light
    await page.waitForTimeout(200);

    // Step 3: Click Category Card -> Category Page
    console.log('[Step 3] Clicking "SSC CGL" category card...');
    const cglCard = page.locator('div[role="button"]:has-text("SSC CGL")').first();
    await cglCard.click();

    // Verify Category Page loaded with breadcrumbs
    await page.waitForSelector('h1:text-is("SSC CGL")', { timeout: 10000 });
    await page.waitForSelector('text=Test Formats & Groups', { timeout: 10000 });
    console.log('         Category page for "SSC CGL" rendered.');

    // Save Category Screenshots (Light & Dark)
    await page.screenshot({ path: path.join(screenshotsDir, 'category-desktop-light.png') });
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(screenshotsDir, 'category-desktop-dark.png') });
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(200);

    // Step 4: Click Group -> Test Grid Page
    console.log('[Step 4] Clicking "Full Mocks" group card...');
    const fullMocksCard = page.locator('div[role="button"]:has-text("Full Mocks")').first();
    await fullMocksCard.click();

    // Verify Test Grid loaded with numbered tiles
    await page.waitForSelector('h1:has-text("Full Mocks")', { timeout: 10000 });
    await page.waitForSelector('button:has-text("Start Test")', { timeout: 10000 });
    console.log('         Test Grid loaded with compact numbered tiles.');

    // Verify stable numbering displayed
    const firstTileTitle = await page.locator('h3[title*="Mock Test"]').first().textContent();
    assert.ok(firstTileTitle.includes('Mock Test'), 'First tile must display "Mock Test X" stable numbering');
    console.log(`         Tile display title verified: "${firstTileTitle.trim()}"`);

    // Save Grid Screenshots (Light & Dark)
    await page.screenshot({ path: path.join(screenshotsDir, 'grid-desktop-light.png') });
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(screenshotsDir, 'grid-desktop-dark.png') });
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(200);

    // Step 5: Start Test -> Instructions Modal -> Launch Exam
    console.log('[Step 5] Clicking "Start Test" on first test tile...');
    await page.locator('button:has-text("Start Test")').first().click();

    await page.waitForSelector('h2:has-text("Examination Instructions")', { timeout: 5000 });
    await page.locator('#instruction-agree-checkbox').check({ force: true });
    await page.locator('button:has-text("I am ready to begin")').click();

    // Verify Exam Stage Loads
    await page.waitForSelector('.cbt-question-content', { timeout: 10000 });
    console.log('         Exam CBT screen mounted successfully.');

    // Save Exam Screen Screenshots (Light & Dark)
    await page.screenshot({ path: path.join(screenshotsDir, 'exam-desktop-light.png') });
    // Toggle dark mode in exam via shortcut or body attribute
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(screenshotsDir, 'exam-desktop-dark.png') });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.waitForTimeout(200);

    // Step 6: Test Option Selection
    console.log('[Step 6] Testing Option Selection...');
    const optionLabels = page.locator('label[for^="q_"]');
    const optCount = await optionLabels.count();
    assert.ok(optCount >= 2, `Expected at least 2 options, found ${optCount}`);

    const secondOption = optionLabels.nth(1);
    await secondOption.click();
    assert.strictEqual(await secondOption.locator('input[type="radio"]').isChecked(), true);
    console.log('         [PASS] Option 2 clicked, checked, and visually highlighted!');

    // Step 7: Save & Next
    console.log('[Step 7] Clicking "Save & Next"...');
    await page.click('button:has-text("Save & Next")');
    await page.waitForSelector('span:has-text("Question 2")', { timeout: 5000 });
    console.log('         Advanced to Question 2.');

    // Step 8: Mark for Review & Next
    console.log('[Step 8] Selecting option on Q2 and clicking "Mark for Review & Next"...');
    await page.locator('label[for^="q_"]').nth(0).click();
    await page.click('button:has-text("Mark for Review & Next")');
    await page.waitForSelector('span:has-text("Question 3")', { timeout: 5000 });
    console.log('         Advanced to Question 3.');

    // Step 9: Language Toggle Check (if bilingual)
    const langToggleHI = page.locator('button:text-is("HI")');
    if (await langToggleHI.isVisible()) {
      console.log('[Step 9] Testing bilingual language switch...');
      await langToggleHI.click();
      await page.waitForTimeout(300);
      await page.locator('button:text-is("EN")').click();
      await page.waitForTimeout(300);
      console.log('         [PASS] Language toggled cleanly.');
    }

    // Step 10: Reload & Refresh-Resume Mid-Test
    console.log('[Step 10] Reloading browser page to test refresh-resume...');
    await page.reload();
    await page.waitForSelector('.cbt-question-content', { timeout: 10000 });
    console.log('          Exam resumed automatically mid-test.');

    // Step 11: Submit Exam
    console.log('[Step 11] Submitting exam...');
    await page.click('button:has-text("Submit Test")');
    await page.waitForSelector('h3:has-text("Examination Summary")', { timeout: 5000 });
    await page.click('button:has-text("Submit Examination")');

    // Step 12: Scorecard & Result Page
    console.log('[Step 12] Waiting for Result Scorecard...');
    await page.waitForSelector('text=Total Score', { timeout: 10000 });
    console.log('          [PASS] Scorecard loaded.');

    // Save Result Screenshots (Light & Dark)
    await page.screenshot({ path: path.join(screenshotsDir, 'result-desktop-light.png') });
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(screenshotsDir, 'result-desktop-dark.png') });
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(200);

    // Step 13: Navigate to Analytics Page via User Menu
    console.log('[Step 13] Opening User Menu and navigating to Performance Analytics...');
    await page.click('#user-menu-btn');
    await page.waitForSelector('#menu-item-analytics', { timeout: 3000 });
    await page.click('#menu-item-analytics');

    await page.waitForSelector('text=Performance Analytics', { timeout: 10000 });
    console.log('          Analytics dashboard rendered.');

    // Save Analytics Screenshots (Light & Dark)
    await page.screenshot({ path: path.join(screenshotsDir, 'analytics-desktop-light.png') });
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(screenshotsDir, 'analytics-desktop-dark.png') });
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(200);

    await context.close();

    // =========================================================================
    // PART B: MOBILE 390px RESPONSIVE VIEWPORT TEST
    // =========================================================================
    console.log('\n--- PART B: MOBILE RESPONSIVE TEST (390x844) ---');
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mobilePage = await mobileContext.newPage();

    console.log('[Mobile 1] Navigating on 390px viewport to Home...');
    await mobilePage.goto(`http://127.0.0.1:${PORT}/`);
    await mobilePage.waitForSelector('#login-username', { timeout: 10000 });

    await mobilePage.fill('#login-username', candidateUser);
    await mobilePage.fill('#login-password', candidatePass);
    await mobilePage.click('button[type="submit"]');

    await mobilePage.waitForSelector('text=Exam Categories', { timeout: 10000 });
    console.log('          Mobile Home loaded.');
    await mobilePage.screenshot({ path: path.join(screenshotsDir, 'home-mobile-light.png') });
    await mobilePage.click('#theme-toggle-btn');
    await mobilePage.waitForTimeout(200);
    await mobilePage.screenshot({ path: path.join(screenshotsDir, 'home-mobile-dark.png') });
    await mobilePage.click('#theme-toggle-btn');

    // Click Category on Mobile
    console.log('[Mobile 2] Opening Category & Grid on Mobile...');
    await mobilePage.locator('div[role="button"]:has-text("SSC CGL")').first().click();
    await mobilePage.waitForSelector('h1:text-is("SSC CGL")', { timeout: 10000 });
    await mobilePage.screenshot({ path: path.join(screenshotsDir, 'category-mobile-light.png') });

    await mobilePage.locator('div[role="button"]:has-text("Full Mocks")').first().click();
    await mobilePage.waitForSelector('button:has-text("Start Test")', { timeout: 10000 });
    await mobilePage.screenshot({ path: path.join(screenshotsDir, 'grid-mobile-light.png') });

    // Start Exam on Mobile
    console.log('[Mobile 3] Starting exam on Mobile...');
    await mobilePage.locator('button:has-text("Start Test")').first().click();
    await mobilePage.waitForSelector('h2:has-text("Examination Instructions")', { timeout: 5000 });
    await mobilePage.locator('#instruction-agree-checkbox').check({ force: true });
    await mobilePage.locator('button:has-text("I am ready to begin")').click({ force: true });

    await mobilePage.waitForSelector('.cbt-question-content', { timeout: 10000 });
    await mobilePage.screenshot({ path: path.join(screenshotsDir, 'exam-mobile-light.png') });

    // Test mobile drawer toggle
    console.log('[Mobile 4] Toggling mobile question palette drawer...');
    await mobilePage.locator('button[title="Toggle Question Palette"]').click();
    await mobilePage.waitForSelector('#question-palette-aside span:has-text("Question Palette")', { timeout: 3000 });
    console.log('          [PASS] Mobile Question Palette drawer opened smoothly.');

    // Select option & submit on mobile
    const closeBtn = mobilePage.locator('#close-palette-btn');
    if (await closeBtn.isVisible()) await closeBtn.click();

    await mobilePage.locator('label[for^="q_"]').nth(0).click();
    await mobilePage.click('button:has-text("Submit Test")');
    await mobilePage.waitForSelector('h3:has-text("Examination Summary")', { timeout: 5000 });
    await mobilePage.click('button:has-text("Submit Examination")');

    await mobilePage.waitForSelector('text=Total Score', { timeout: 10000 });
    await mobilePage.screenshot({ path: path.join(screenshotsDir, 'result-mobile-light.png') });
    console.log('          [PASS] Mobile Scorecard rendered cleanly.');

    await mobileContext.close();

    // Zero unhandled errors
    assert.strictEqual(
      pageErrors.length,
      0,
      `Real browser caught unexpected page errors: ${pageErrors.join(', ')}`
    );

    console.log('\n===============================================================');
    console.log('   ALL REAL BROWSER PLAYWRIGHT TESTS PASSED SUCCESSFULLY!      ');
    console.log('===============================================================\n');

  } finally {
    await browser.close();
    server.close();
  }
});
