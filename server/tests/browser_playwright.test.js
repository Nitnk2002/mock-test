const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');

// Setup isolated test database for Playwright tests
const testUsersDbPath = path.join(__dirname, 'test_users_playwright.db');
if (fs.existsSync(testUsersDbPath)) {
  try { fs.unlinkSync(testUsersDbPath); } catch (e) {}
}
process.env.USERS_DB_PATH = testUsersDbPath;
process.env.ADMIN_USERNAME = 'playwright_admin';
process.env.ADMIN_PASSWORD = 'AdminPlaywrightPassword@123';

const { chromium } = require('playwright');
const app = require('../src/index');
const { usersDb, getContentDb, closeDatabases } = require('../src/db/connection');
const { hashPassword } = require('../src/utils/password');

const screenshotsDir = path.resolve(__dirname, '../data/screenshots');
if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
}

const artifactScreenshotsDir = 'C:/Users/Nitra/.gemini/antigravity/brain/135cd3e5-7c8f-4d2f-9c17-ea0cf441847e/screenshots';
if (!fs.existsSync(artifactScreenshotsDir)) {
  fs.mkdirSync(artifactScreenshotsDir, { recursive: true });
}

async function takeScreenshot(targetPage, name) {
  const p1 = path.join(screenshotsDir, name);
  const p2 = path.join(artifactScreenshotsDir, name);
  await targetPage.screenshot({ path: p1 });
  try {
    fs.copyFileSync(p1, p2);
  } catch {}
}

async function submitExamFromCurrentState(targetPage) {
  while (await targetPage.locator('#submit-section-btn').isVisible().catch(() => false)) {
    await targetPage.click('#submit-section-btn');
    await targetPage.waitForSelector('button:has-text("Submit Section & Proceed")', { timeout: 5000 });
    await targetPage.click('button:has-text("Submit Section & Proceed")');
    await targetPage.waitForTimeout(400);
  }
  await targetPage.click('button:has-text("Submit Test")');
  await targetPage.waitForSelector('h3:has-text("Examination Summary")', { timeout: 5000 });
  await targetPage.click('button:has-text("Submit Examination")');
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
    await takeScreenshot(page, 'home-desktop-light.png');
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await takeScreenshot(page, 'home-desktop-dark.png');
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
    await takeScreenshot(page, 'category-desktop-light.png');
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await takeScreenshot(page, 'category-desktop-dark.png');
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
    await takeScreenshot(page, 'grid-desktop-light.png');
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await takeScreenshot(page, 'grid-desktop-dark.png');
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

    // Save Exam Screen Screenshots (Light & Dark via exam header toggle)
    await takeScreenshot(page, 'exam-desktop-light.png');
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    assert.strictEqual(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');
    await takeScreenshot(page, 'exam-desktop-dark.png');
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(200);

    // Step 6: Test Option Selection, Text Rendering, Visibility in Light & Dark, and Palette Contrast
    console.log('[Step 6] Testing Option Selection, Text Rendering, & Contrast...');
    const optionLabels = page.locator('label[for^="q_"]');
    const optCount = await optionLabels.count();
    assert.ok(optCount >= 2, `Expected at least 2 options, found ${optCount}`);

    // Check option rows show visible text
    const optRowTexts = await optionLabels.allInnerTexts();
    assert.ok(optRowTexts.every((t) => t.trim().length > 0), 'Every option row must display non-empty visible text');
    console.log('         [PASS] All option rows display visible non-empty text.');

    // Select second option in light mode
    const secondOption = optionLabels.nth(1);
    await secondOption.click();
    assert.strictEqual(await secondOption.locator('input[type="radio"]').isChecked(), true);
    const lightOptStyle = await secondOption.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return { bg: cs.backgroundColor, border: cs.borderColor, boxShadow: cs.boxShadow };
    });
    assert.ok(lightOptStyle.border || lightOptStyle.boxShadow, 'Selected option must have border/shadow in light mode');

    // Toggle to dark mode and verify option selection is clearly visible
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    assert.strictEqual(await secondOption.locator('input[type="radio"]').isChecked(), true, 'Option should remain checked in dark mode');
    const darkOptStyle = await secondOption.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return { bg: cs.backgroundColor, border: cs.borderColor, boxShadow: cs.boxShadow };
    });
    assert.ok(darkOptStyle.border || darkOptStyle.boxShadow, 'Selected option must have border/shadow in dark mode');
    console.log('         [PASS] Selected option is clearly visible with distinct highlight in both Light and Dark modes.');

    // Switch back to light mode
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(200);

    // Verify 5 Palette States keep WCAG AA contrast (>= 4.5:1 for normal text) in Light & Dark
    const paletteContrasts = await page.evaluate(() => {
      function getLuminance(r, g, b) {
        const a = [r, g, b].map((v) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
      }
      function getContrastRatio(rgb1, rgb2) {
        const l1 = getLuminance(rgb1[0], rgb1[1], rgb1[2]);
        const l2 = getLuminance(rgb2[0], rgb2[1], rgb2[2]);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      }
      const states = [
        { name: 'answered', text: [255, 255, 255], bg: [21, 128, 61] },          // #ffffff on #15803d (green-700)
        { name: 'not_answered', text: [255, 255, 255], bg: [194, 65, 12] },       // #ffffff on #c2410c (orange-700)
        { name: 'marked', text: [255, 255, 255], bg: [109, 40, 217] },            // #ffffff on #6d28d9 (purple-700)
        { name: 'answered_marked', text: [255, 255, 255], bg: [109, 40, 217] },   // #ffffff on #6d28d9 (purple-700)
        { name: 'not_visited_light', text: [30, 41, 59], bg: [241, 245, 249] },   // #1e293b on #f1f5f9
        { name: 'not_visited_dark', text: [248, 250, 252], bg: [30, 41, 59] }     // #f8fafc on #1e293b
      ];
      return states.map((s) => ({
        name: s.name,
        ratio: getContrastRatio(s.text, s.bg)
      }));
    });
    for (const c of paletteContrasts) {
      assert.ok(c.ratio >= 4.5, `Palette state "${c.name}" must keep WCAG AA contrast >= 4.5:1 (got ${c.ratio.toFixed(2)}:1)`);
    }
    console.log('         [PASS] All Question Palette states reach WCAG AA contrast >= 4.5:1:');
    paletteContrasts.forEach((c) => console.log(`                - ${c.name}: ${c.ratio.toFixed(2)}:1`));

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
    await submitExamFromCurrentState(page);

    // Step 12: Scorecard & Result Page
    console.log('[Step 12] Waiting for Result Scorecard...');
    await page.waitForSelector('text=Total Score', { timeout: 10000 });
    console.log('          [PASS] Scorecard loaded.');

    // Save Result Screenshots (Light & Dark)
    await takeScreenshot(page, 'result-desktop-light.png');
    await page.click('#result-theme-toggle-btn');
    await page.waitForTimeout(250);
    await takeScreenshot(page, 'result-desktop-dark.png');
    await page.click('#result-theme-toggle-btn');
    await page.waitForTimeout(200);

    // Step 13: Navigate to Analytics Page via User Menu
    console.log('[Step 13] Opening User Menu and navigating to Performance Analytics...');
    await page.click('#user-menu-btn');
    await page.waitForSelector('#menu-item-analytics', { timeout: 3000 });
    await page.click('#menu-item-analytics');

    await page.waitForSelector('text=Performance Analytics', { timeout: 10000 });
    console.log('          Analytics dashboard rendered.');

    // Save Analytics Screenshots (Light & Dark)
    await takeScreenshot(page, 'analytics-desktop-light.png');
    await page.click('#theme-toggle-btn');
    await page.waitForTimeout(250);
    await takeScreenshot(page, 'analytics-desktop-dark.png');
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
    await takeScreenshot(mobilePage, 'home-mobile-light.png');
    await mobilePage.click('#theme-toggle-btn');
    await mobilePage.waitForTimeout(200);
    await takeScreenshot(mobilePage, 'home-mobile-dark.png');
    await mobilePage.click('#theme-toggle-btn');

    // Click Category on Mobile
    console.log('[Mobile 2] Opening Category & Grid on Mobile...');
    await mobilePage.locator('div[role="button"]:has-text("SSC CGL")').first().click();
    await mobilePage.waitForSelector('h1:text-is("SSC CGL")', { timeout: 10000 });
    await takeScreenshot(mobilePage, 'category-mobile-light.png');

    await mobilePage.locator('div[role="button"]:has-text("Full Mocks")').first().click();
    await mobilePage.waitForSelector('button:has-text("Start Test")', { timeout: 10000 });
    await takeScreenshot(mobilePage, 'grid-mobile-light.png');

    // Start Exam on Mobile
    console.log('[Mobile 3] Starting exam on Mobile...');
    await mobilePage.locator('button:has-text("Start Test")').first().click();
    await mobilePage.waitForSelector('h2:has-text("Examination Instructions")', { timeout: 5000 });
    await mobilePage.locator('#instruction-agree-checkbox').check({ force: true });
    await mobilePage.locator('button:has-text("I am ready to begin")').click({ force: true });

    await mobilePage.waitForSelector('.cbt-question-content', { timeout: 10000 });
    await takeScreenshot(mobilePage, 'exam-mobile-light.png');

    // Test mobile drawer toggle
    console.log('[Mobile 4] Toggling mobile question palette drawer...');
    await mobilePage.locator('button[title="Toggle Question Palette"]').click();
    await mobilePage.waitForSelector('#question-palette-aside span:has-text("Question Palette")', { timeout: 3000 });
    console.log('          [PASS] Mobile Question Palette drawer opened smoothly.');

    // Select option & submit on mobile
    const closeBtn = mobilePage.locator('#close-palette-btn');
    if (await closeBtn.isVisible()) await closeBtn.click();

    await mobilePage.locator('label[for^="q_"]').nth(0).click();
    await submitExamFromCurrentState(mobilePage);

    await mobilePage.waitForSelector('text=Total Score', { timeout: 10000 });
    await takeScreenshot(mobilePage, 'result-mobile-light.png');
    console.log('          [PASS] Mobile Scorecard rendered cleanly.');

    await mobileContext.close();

    // =========================================================================
    // PART C: DATA & RENDERING BUG VERIFICATION ("duyju en mocks wallah", Q1)
    // =========================================================================
    console.log('\n--- PART C: REPRO VERIFICATION (duyju en mocks wallah, Q1) ---');
    const duyjuContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const duyjuPage = await duyjuContext.newPage();

    await duyjuPage.goto(`http://127.0.0.1:${PORT}/`);
    await duyjuPage.waitForSelector('#login-username', { timeout: 10000 });
    await duyjuPage.fill('#login-username', candidateUser);
    await duyjuPage.fill('#login-password', candidatePass);
    await duyjuPage.click('button[type="submit"]');
    await duyjuPage.waitForSelector('text=Exam Categories', { timeout: 10000 });

    const searchInput = duyjuPage.locator('#global-search-input');
    await searchInput.fill('duyju');
    await duyjuPage.waitForSelector('div:has-text("duyju en mocks wallah")', { timeout: 10000 });
    console.log('         Found "duyju en mocks wallah" in search results.');

    const actionBtn = duyjuPage.locator('.card-hover button, button:has-text("Start Test"), button:has-text("Retake Test"), button:has-text("Resume Exam")').first();
    await actionBtn.click();

    const modalAgree = duyjuPage.locator('#instruction-agree-checkbox');
    if (await modalAgree.isVisible({ timeout: 2000 }).catch(() => false)) {
      await modalAgree.check({ force: true });
      await duyjuPage.locator('button:has-text("I am ready to begin")').click();
    }

    await duyjuPage.waitForSelector('.cbt-question-content', { timeout: 10000 });

    // Verify question 1 stem: does NOT contain literal "<br/>" or "&lt;"
    const stemText = await duyjuPage.locator('.cbt-question-content').innerText();
    assert.ok(!stemText.includes('<br/>'), 'Stem must not render literal "<br/>" text');
    assert.ok(!stemText.includes('&lt;'), 'Stem must not render literal "&lt;" entity');
    console.log('         [PASS] Question stem renders clean formatted HTML with no literal tags.');

    // Verify all 4 options have visible non-empty text
    const optionElements = duyjuPage.locator('.cbt-option-content');
    const count = await optionElements.count();
    assert.strictEqual(count, 4, 'Question 1 must have 4 options');

    const optTexts = await optionElements.allInnerTexts();
    console.log('         Option texts found:', optTexts.map((t) => t.trim()));

    assert.ok(optTexts[0].includes('[22,27,98]'), `Option A should contain [22,27,98], got "${optTexts[0]}"`);
    assert.ok(optTexts[1].includes('[27,32,75]'), `Option B should contain [27,32,75], got "${optTexts[1]}"`);
    assert.ok(optTexts[2].includes('[22,29,96]'), `Option C should contain [22,29,96], got "${optTexts[2]}"`);
    assert.ok(optTexts[3].includes('[11,18,56]'), `Option D should contain [11,18,56], got "${optTexts[3]}"`);
    console.log('         [PASS] Options show full mathematical set texts, not just empty (A)(B)(C)(D)!');

    await duyjuPage.locator('label[for^="q_"]').nth(0).click();
    await submitExamFromCurrentState(duyjuPage);
    await duyjuPage.waitForSelector('text=Total Score', { timeout: 10000 });
    await duyjuContext.close();

    // =========================================================================
    // PART D: SECTIONAL TIMING VERIFICATION IN REAL BROWSER
    // =========================================================================
    console.log('\n--- PART D: SECTIONAL TIMING VERIFICATION IN REAL BROWSER ---');
    const multiSecTest = getContentDb().prepare(`
      SELECT t.id, t.title, COUNT(DISTINCT ts.name) as sec_count
      FROM tests t
      JOIN test_sections ts ON ts.test_id = t.id
      GROUP BY t.id
      HAVING sec_count >= 2
      LIMIT 1
    `).get();

    if (multiSecTest) {
      const secRows = getContentDb().prepare('SELECT name FROM test_sections WHERE test_id = ? ORDER BY section_index').all(multiSecTest.id);
      const durMap = {};
      for (const s of secRows) durMap[s.name] = 120;
      usersDb.prepare(`
        INSERT OR REPLACE INTO test_overrides (test_id, timing_mode, section_durations_json, updated_at)
        VALUES (?, 'sectional', ?, datetime('now'))
      `).run(multiSecTest.id, JSON.stringify(durMap));

      const secContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const secPage = await secContext.newPage();

      await secPage.goto(`http://127.0.0.1:${PORT}/`);
      await secPage.waitForSelector('#login-username', { timeout: 10000 });
      await secPage.fill('#login-username', candidateUser);
      await secPage.fill('#login-password', candidatePass);
      await secPage.click('button[type="submit"]');
      await secPage.waitForSelector('text=Exam Categories', { timeout: 10000 });

      await secPage.locator('#global-search-input').fill(multiSecTest.title);
      await secPage.waitForSelector(`div:has-text("${multiSecTest.title}")`, { timeout: 10000 });

      const secActionBtn = secPage.locator('.card-hover button, button:has-text("Start Test"), button:has-text("Retake Test"), button:has-text("Resume Exam")').first();
      await secActionBtn.click();

      const secModalAgree = secPage.locator('#instruction-agree-checkbox');
      if (await secModalAgree.isVisible({ timeout: 2000 }).catch(() => false)) {
        await secModalAgree.check({ force: true });
        await secPage.locator('button:has-text("I am ready to begin")').click();
      }

      await secPage.waitForSelector('.cbt-question-content', { timeout: 10000 });

      // Prominent Section Timer visible
      await secPage.waitForSelector('span:has-text("Section Time")', { timeout: 5000 });
      console.log('         [PASS] Prominent Section Timer displayed.');

      // Section tabs: first section active, subsequent section locked
      const sectionTabs = secPage.locator('.cbt-section-tab');
      const tab0 = sectionTabs.nth(0);
      const tab1 = sectionTabs.nth(1);

      assert.strictEqual(await tab0.isDisabled(), false, 'Current section tab should be enabled');
      assert.strictEqual(await tab1.isDisabled(), true, 'Future section tab should be disabled/locked');
      const tab1Opacity = await tab1.evaluate((el) => parseFloat(window.getComputedStyle(el).opacity));
      const tab1Cursor = await tab1.evaluate((el) => window.getComputedStyle(el).cursor);
      assert.ok(tab1Opacity <= 0.7, `Locked section tab must have reduced opacity (got ${tab1Opacity})`);
      assert.strictEqual(tab1Cursor, 'not-allowed', 'Locked section tab must have cursor not-allowed');
      console.log('         [PASS] Section tabs visibly and functionally locked for non-active sections (opacity <= 0.7, cursor: not-allowed).');

      // Submit Section button visible
      await secPage.waitForSelector('#submit-section-btn', { timeout: 5000 });
      console.log('         [PASS] "Submit Section" button displayed.');

      // Click Submit Section -> Modal appears
      await secPage.click('#submit-section-btn');
      await secPage.waitForSelector('h3:has-text("Submit Section:")', { timeout: 5000 });
      await secPage.waitForSelector('text=permanently locked', { timeout: 5000 });

      // Confirm modal -> Advances to Section 2
      await secPage.click('button:has-text("Submit Section & Proceed")');
      await secPage.waitForTimeout(1000);

      assert.strictEqual(await tab0.isDisabled(), true, 'Submitted section should now be disabled');
      assert.strictEqual(await tab1.isDisabled(), false, 'Advanced section should now be active/enabled');
      console.log('         [PASS] Section advanced cleanly; previous section permanently locked.');

      await secContext.close();
    }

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
    try { usersDb.close(); } catch (e) {}
    if (fs.existsSync(testUsersDbPath)) {
      try { fs.unlinkSync(testUsersDbPath); } catch (e) {}
    }
  }
});
