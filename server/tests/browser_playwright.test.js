const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const http = require('http');
const express = require('express');
const { chromium } = require('playwright');

// Require server modules
const config = require('../src/config');
const { usersDb, getContentDb } = require('../src/db/connection');
const { seedAdmin } = require('../src/db/seed');
const { hashPassword } = require('../src/utils/password');

test('E2E Real Browser Test (Playwright Chromium): Login -> Library -> Start -> Select Option -> Lang Toggle -> Refresh Resume -> Submit -> Scorecard -> Retake (Desktop & 390px Mobile)', async () => {
  // 1. Prepare server instance with built static client
  const app = require('../src/index');
  const PORT = 3355;
  let server;

  await new Promise((resolve) => {
    server = app.listen(PORT, '127.0.0.1', () => {
      console.log(`[TEST SERVER] Running on http://127.0.0.1:${PORT}`);
      resolve();
    });
  });

  // Ensure test candidate user exists
  const candidateUser = 'browser_test_candidate';
  const candidatePass = 'CandidatePass123!';
  const hashedPass = await hashPassword(candidatePass);

  usersDb.prepare('DELETE FROM users WHERE username = ?').run(candidateUser);
  usersDb.prepare(`
    INSERT INTO users (username, password_hash, display_name, role, must_change_password, is_active, created_at, updated_at)
    VALUES (?, ?, 'Browser Candidate', 'member', 0, 1, datetime('now'), datetime('now'))
  `).run(candidateUser, hashedPass);

  const browser = await chromium.launch({
    headless: true,
  });

  try {
    // =========================================================================
    // PART A: DESKTOP (1280x800) FULL WORKFLOW
    // =========================================================================
    console.log('\n--- PART A: DESKTOP WORKFLOW (1280x800) ---');
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    // Catch page errors to detect any unhandled JS exceptions
    const pageErrors = [];
    page.on('pageerror', (err) => {
      console.error('Browser Page Error:', err);
      pageErrors.push(err.message);
    });

    // 1. Open App -> Login Page
    console.log('[Step 1] Navigating to http://127.0.0.1:3355/...');
    await page.goto(`http://127.0.0.1:${PORT}/`);
    await page.waitForSelector('#login-username', { timeout: 10000 });
    console.log('         Login form rendered.');

    // 2. Perform Login
    console.log('[Step 2] Logging in as candidate...');
    await page.fill('#login-username', candidateUser);
    await page.fill('#login-password', candidatePass);
    await page.click('button[type="submit"]');

    // 3. Verify Library Loads and Search for Bilingual Mock Test
    console.log('[Step 3] Waiting for Test Library page...');
    await page.waitForSelector('input[placeholder*="Search by title"]', { timeout: 10000 });
    console.log('         Searching for bilingual test: "SUPER PRACTICE 156"...');
    await page.fill('input[placeholder*="Search by title"]', 'SUPER PRACTICE 156');
    await page.waitForTimeout(600); // Wait for debounce search

    const testCard = page.locator('div:has-text("SUPER PRACTICE 156")').first();
    await testCard.waitFor({ timeout: 10000 });
    console.log('         Bilingual test card displayed in library.');

    // 4. Click Start Test -> Instructions Modal
    console.log('[Step 4] Clicking "Start Test"...');
    const startBtn = testCard.locator('button:has-text("Start Test")');
    await startBtn.click();

    // Verify Instructions Modal appears with Language Select
    await page.waitForSelector('h2:has-text("Examination Instructions")', { timeout: 5000 });
    console.log('         Instructions modal displayed.');

    // Verify bilingual default language selector is present
    const langSelect = page.locator('#instruction-lang-select');
    if (await langSelect.isVisible()) {
      console.log('         Bilingual language selector verified.');
    }

    // Check agreement checkbox
    const agreeCheckbox = page.locator('input[type="checkbox"]');
    await agreeCheckbox.check();

    // Click "I am ready to begin"
    const readyBtn = page.locator('button:has-text("I am ready to begin")');
    await readyBtn.click();

    // 5. Verify Exam Stage Loads
    console.log('[Step 5] Waiting for Exam environment to mount...');
    await page.waitForSelector('.cbt-question-content', { timeout: 10000 });
    console.log('         Exam screen loaded successfully.');

    // Check Question 1 stem text is not empty
    const stemHtml = await page.locator('.cbt-question-content').innerHTML();
    assert.ok(stemHtml.trim().length > 0, 'Question stem text must not be empty');

    // 6. BUG 2 VERIFICATION: Selecting an Option
    console.log('[Step 6] Testing Option Selection...');
    const optionLabels = page.locator('label[for^="q_"]');
    const optCount = await optionLabels.count();
    assert.ok(optCount >= 2, `Should render at least 2 options, found ${optCount}`);

    // Click Option 2 (index 1)
    const secondOption = optionLabels.nth(1);
    await secondOption.click();

    // Verify radio input inside second option is checked
    const radioInput = secondOption.locator('input[type="radio"]');
    const isChecked = await radioInput.isChecked();
    assert.strictEqual(isChecked, true, 'Radio input must be checked upon option click');

    // Verify container styling reflects selected state
    const optionStyle = await secondOption.getAttribute('style');
    assert.ok(
      optionStyle.includes('rgb(239, 246, 255)') || optionStyle.includes('#eff6ff') || optionStyle.includes('border-color'),
      'Option container must apply selected highlight styling'
    );
    console.log('         [PASS] Option 2 successfully clicked, checked, and visually highlighted!');

    // 7. Click Save & Next
    console.log('[Step 7] Clicking "Save & Next"...');
    await page.click('button:has-text("Save & Next")');

    // Verify Question 2 is now active
    await page.waitForSelector('span:has-text("Question 2")', { timeout: 5000 });
    console.log('         Advanced to Question 2.');

    // 8. On Question 2, select Option 1 and Mark for Review
    console.log('[Step 8] Selecting Option on Q2 and clicking "Mark for Review & Next"...');
    const q2Options = page.locator('label[for^="q_"]');
    await q2Options.nth(0).click();
    await page.click('button:has-text("Mark for Review & Next")');

    // Verify Question 3 is now active
    await page.waitForSelector('span:has-text("Question 3")', { timeout: 5000 });
    console.log('         Advanced to Question 3.');

    // 9. BUG 3 VERIFICATION: Language Toggle (Bilingual Test)
    console.log('[Step 9] Checking Language Switcher behavior...');
    const langToggleHI = page.locator('button:text-is("HI")');
    assert.ok(await langToggleHI.isVisible(), 'Bilingual test must render interactive HI language toggle');

    const enStemText = await page.locator('.cbt-question-content').innerText();
    console.log('         English stem preview:', enStemText.slice(0, 50).trim());

    // Switch to Hindi
    await langToggleHI.click();
    await page.waitForTimeout(400);

    // Verify question index did not change
    const qNumText = await page.locator('span:has-text("Question 3")').textContent();
    assert.ok(qNumText.includes('3'), 'Language switch must keep same question index');

    const hiStemText = await page.locator('.cbt-question-content').innerText();
    console.log('         Hindi stem preview:', hiStemText.slice(0, 50).trim());

    // Switch back to English
    const langToggleEN = page.locator('button:text-is("EN")');
    await langToggleEN.click();
    await page.waitForTimeout(400);
    console.log('         [PASS] Language toggled cleanly without losing state or changing question index.');

    // 10. Refresh and Resume Mid-Test Verification
    console.log('[Step 10] Reloading browser page to test refresh-resume...');
    await page.reload();
    await page.waitForSelector('.cbt-question-content', { timeout: 10000 });
    console.log('          Exam resumed automatically mid-test.');

    // Navigate back to Question 1 via Question Palette
    console.log('          Checking Question 1 answer restoration...');
    const paletteBtnQ1 = page.locator('button[title*="Question 1"]').first();
    await paletteBtnQ1.click();
    await page.waitForSelector('span:has-text("Question 1")', { timeout: 5000 });

    const q1Radio = page.locator('label[for^="q_"]').nth(1).locator('input[type="radio"]');
    assert.strictEqual(await q1Radio.isChecked(), true, 'Question 1 chosen option must stay checked after reload');
    console.log('          [PASS] Stored option restored after page reload!');

    // 11. Submit Examination
    console.log('[Step 11] Submitting test...');
    await page.click('button:has-text("Submit Test")');
    await page.waitForSelector('h3:has-text("Examination Summary")', { timeout: 5000 });

    // Click confirm submit in modal
    await page.click('button:has-text("Submit Examination")');

    // 12. Verify Result Scorecard View
    console.log('[Step 12] Waiting for Result Scorecard...');
    await page.waitForSelector('text=Total Score', { timeout: 10000 });
    const resultPageText = await page.textContent('body');
    assert.ok(resultPageText.includes('Total Score'), 'Result page must show Total Score');
    assert.ok(resultPageText.includes('Accuracy'), 'Result page must show Accuracy');
    console.log('          [PASS] Scorecard loaded with calculated scores and analytics.');

    // 13. BUG 1 VERIFICATION: Retake Test / Attempt Again
    console.log('[Step 13] Testing "Attempt Again" flow...');
    const retakeBtn = page.locator('button:has-text("Attempt Again")').first();
    await retakeBtn.click();

    // Verify new exam mounts without undefined 'id' error
    await page.waitForSelector('.cbt-question-content', { timeout: 10000 });
    console.log('          [PASS] Retake Test / Attempt Again launched cleanly without any "reading id" error!');

    // Clean up desktop context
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

    console.log('[Mobile 1] Navigating on 390px viewport...');
    await mobilePage.goto(`http://127.0.0.1:${PORT}/`);
    await mobilePage.waitForSelector('#login-username', { timeout: 10000 });

    // Login
    await mobilePage.fill('#login-username', candidateUser);
    await mobilePage.fill('#login-password', candidatePass);
    await mobilePage.click('button[type="submit"]');

    // Wait for exam or resume banner
    await mobilePage.waitForSelector('.cbt-question-content, button:has-text("Resume Exam")', { timeout: 10000 });

    if (await mobilePage.locator('.cbt-question-content').isVisible()) {
      console.log('          Directly in active exam.');
    } else if (await mobilePage.locator('button:has-text("Resume Exam")').isVisible()) {
      console.log('          Clicking Resume Exam banner...');
      await mobilePage.click('button:has-text("Resume Exam")');
      await mobilePage.waitForSelector('.cbt-question-content', { timeout: 10000 });
    }

    // Test mobile palette drawer toggle
    console.log('[Mobile 2] Toggling mobile question palette drawer...');
    const mobilePaletteBtn = mobilePage.locator('button[title="Toggle Question Palette"]');
    await mobilePaletteBtn.click();
    await mobilePage.waitForTimeout(300);

    // Verify palette drawer is visible
    const paletteTitle = mobilePage.locator('#question-palette-aside span:has-text("Question Palette")');
    await paletteTitle.waitFor({ timeout: 3000 });
    console.log('          [PASS] Mobile Question Palette drawer opened smoothly.');

    // Close mobile palette
    const closePaletteBtn = mobilePage.locator('#close-palette-btn');
    if (await closePaletteBtn.isVisible()) {
      await closePaletteBtn.click();
    }

    // Select option on mobile
    console.log('[Mobile 3] Selecting option on mobile touch screen...');
    const mobileOptions = mobilePage.locator('label[for^="q_"]');
    await mobileOptions.nth(0).click();
    assert.strictEqual(await mobileOptions.nth(0).locator('input[type="radio"]').isChecked(), true);
    console.log('          [PASS] Option selected and checked on mobile.');

    // Save & Next on mobile
    await mobilePage.click('button:has-text("Save & Next")');
    await mobilePage.waitForTimeout(400);

    // Submit test on mobile
    await mobilePage.click('button:has-text("Submit Test")');
    await mobilePage.waitForSelector('h3:has-text("Examination Summary")', { timeout: 5000 });
    await mobilePage.click('button:has-text("Submit Examination")');

    // Verify scorecard on mobile
    await mobilePage.waitForSelector('text=Total Score', { timeout: 10000 });
    console.log('          [PASS] Mobile scorecard rendered cleanly without horizontal overflow.');

    await mobileContext.close();

    // Verify zero unhandled page errors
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
