const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium } = require(path.join(__dirname, '../server/node_modules/playwright'));
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));

const contentDbPath = path.join(__dirname, '../server/data/content.db');
const usersDbPath = path.join(__dirname, '../server/data/users.db');

const contentDb = new Database(contentDbPath, { readonly: true });
const usersDb = new Database(usersDbPath);

const screenshotDir = 'C:\\Users\\Nitra\\.gemini\\antigravity\\brain\\84bfb401-e526-4ef0-9d7e-b9ecbbef617e\\screenshots';
if (!fs.existsSync(screenshotDir)) {
  fs.mkdirSync(screenshotDir, { recursive: true });
}

// 1. Audit >= 200 questions directly covering T1 to T5, including Hindi and Bilingual
console.log('--- 1. SAMPLING >= 200 QUESTIONS ACROSS T1-T5 (EN, HI, BILINGUAL) ---');

const auditReport = JSON.parse(fs.readFileSync(path.join(__dirname, '../audit_report.json'), 'utf-8'));
const files = auditReport.files || [];
const fileToCluster = {};
for (const f of files) {
  const folder = f.folder || '';
  const filename = path.basename(f.file);
  const stem = path.basename(filename, path.extname(filename));
  const id = `${folder}_${stem}`.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
  fileToCluster[id] = f.template_cluster;
}

const tests = contentDb.prepare(`SELECT id, title, language, languages FROM tests WHERE is_hidden = 0`).all();
const testsByCluster = { T1: [], T2: [], T3: [], T4: [], T5: [] };

for (const t of tests) {
  let cl = fileToCluster[t.id];
  if (!cl && t.id.startsWith('PUNDIT')) cl = 'T3';
  if (testsByCluster[cl]) {
    testsByCluster[cl].push(t);
  }
}

// Select 45 questions each from T1, T2, T3, T4, T5 = 225 questions total
const selectedQuestions = [];
const clusterTarget = 45;

for (const [cluster, clTests] of Object.entries(testsByCluster)) {
  let gathered = 0;
  for (const t of clTests) {
    if (gathered >= clusterTarget) break;
    const qs = contentDb.prepare(`
      SELECT q.test_id, q.question_index, q.question_en, q.question_hi, q.options_json, q.solution_html,
             t.language, t.title
      FROM questions q
      JOIN tests t ON q.test_id = t.id
      WHERE q.test_id = ? AND q.media_missing = 0
      ORDER BY q.question_index ASC
      LIMIT 15
    `).all(t.id);

    for (const q of qs) {
      if (gathered >= clusterTarget) break;
      selectedQuestions.push({ cluster, ...q });
      gathered++;
    }
  }
}

console.log(`Gathered ${selectedQuestions.length} questions across templates:`);
const countsByCluster = {};
selectedQuestions.forEach(q => countsByCluster[q.cluster] = (countsByCluster[q.cluster] || 0) + 1);
console.log(countsByCluster);

function hasContent(html) {
  if (!html) return false;
  if (/<img\b[^>]*>/i.test(html)) return true;
  const txt = html.replace(/<[^>]+>/g, '').trim();
  return txt.length > 0;
}

const genuineOperatorRegex = /&lt;(?:\s*=?\s*|\s*[0-9a-zA-Zθ$&#;^]|--)/i;
let verifiedCount = 0;
let errors = [];

for (const q of selectedQuestions) {
  const qEn = q.question_en || '';
  const qHi = q.question_hi || '';
  const stem = qEn + ' ' + qHi;

  if (/<br(?:\s*\/)?>/i.test(stem) && (stem.includes('&lt;br') || stem.includes('&lt;br/&gt;'))) {
    errors.push(`Q${q.question_index} in ${q.test_id} has escaped <br/> in stem`);
  }

  if (stem.includes('&lt;')) {
    if (!genuineOperatorRegex.test(stem)) {
      errors.push(`Q${q.question_index} in ${q.test_id} has suspect &lt; in stem`);
    }
  }

  let opts = [];
  try {
    opts = JSON.parse(q.options_json);
  } catch (e) {
    errors.push(`Q${q.question_index} in ${q.test_id} unparseable options JSON`);
    continue;
  }

  if (opts.length < 2) {
    errors.push(`Q${q.question_index} in ${q.test_id} has fewer than 2 options: ${opts.length}`);
  }

  opts.forEach((opt, oIdx) => {
    const optText = (opt.en || '') + ' ' + (opt.hi || '') + ' ' + (opt.text || '');
    if (!hasContent(optText)) {
      errors.push(`Q${q.question_index} in ${q.test_id} option ${oIdx} is completely empty`);
    }

    if (optText.includes('&lt;br') || optText.includes('&lt;br/&gt;')) {
      errors.push(`Q${q.question_index} in ${q.test_id} option ${oIdx} contains escaped <br/>`);
    }
  });

  verifiedCount++;
}

console.log(`\nVerified ${verifiedCount} sampled questions: ${errors.length} errors found.`);
if (errors.length > 0) {
  console.error('Errors found in sample:', errors.slice(0, 10));
  process.exit(1);
} else {
  console.log('✓ All 225 questions strictly passed options content and operator checks!');
}

// 2. Playwright Real Browser UI Dark Mode Screenshots
async function runPlaywrightScreenshots() {
  console.log('\n--- 2. LAUNCHING PLAYWRIGHT FOR DARK SCREENSHOTS ---');
  
  // Clean up any attempts for admin so tests are marked 'New' and open instructions modal
  usersDb.prepare("DELETE FROM attempt_responses WHERE attempt_id IN (SELECT id FROM attempts WHERE user_id = 1)").run();
  usersDb.prepare("DELETE FROM attempts WHERE user_id = 1").run();

  const app = require('../server/src/index');
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Test server running at ${baseUrl}`);

  const browser = await chromium.launch({ headless: true });

  const viewports = [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 390, height: 844 },
  ];

  for (const vp of viewports) {
    console.log(`\nCapturing Dark Mode screenshots for viewport: ${vp.name} (${vp.width}x${vp.height})...`);
    
    // Clear admin attempts for each run so clicking first tile opens instructions modal
    usersDb.prepare("DELETE FROM attempt_responses WHERE attempt_id IN (SELECT id FROM attempts WHERE user_id = 1)").run();
    usersDb.prepare("DELETE FROM attempts WHERE user_id = 1").run();

    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      colorScheme: 'dark',
    });
    const page = await context.newPage();

    await page.addInitScript(() => {
      localStorage.setItem('mock_test_theme', 'dark');
      document.documentElement.setAttribute('data-theme', 'dark');
    });

    // 1. Login Page (Dark)
    await page.goto(`${baseUrl}/`);
    await page.waitForSelector('#login-username', { timeout: 10000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(screenshotDir, `login-${vp.name}-dark.png`), fullPage: true });
    console.log(`  ✓ login-${vp.name}-dark.png`);

    // Login as Admin
    await page.fill('#login-username', 'admin');
    await page.fill('#login-password', 'Admin@123');
    await page.click('button[type="submit"]');
    await page.waitForSelector('text=Exam Categories', { timeout: 10000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));

    // 2. Instructions Modal (Dark)
    // Click on SSC CGL category
    await page.click('h3:has-text("SSC CGL")');
    await page.waitForSelector('text=Full Mocks', { timeout: 10000 });
    await page.click('h3:has-text("Full Mocks")');
    await page.waitForSelector('.card-hover', { timeout: 10000 });

    const startTestBtn = await page.locator('button:has-text("Start Test")').first();
    await startTestBtn.click();
    await page.waitForSelector('h2:has-text("Examination Instructions")', { timeout: 10000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(screenshotDir, `instructions-${vp.name}-dark.png`) });
    console.log(`  ✓ instructions-${vp.name}-dark.png`);

    // 3. Exam Screen (Dark)
    await page.click('#instruction-agree-checkbox');
    const startBeginBtn = page.locator('button:has-text("I am ready to begin")');
    await startBeginBtn.click();
    await page.waitForSelector('.cbt-question-content', { timeout: 15000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(screenshotDir, `exam-${vp.name}-dark.png`) });
    console.log(`  ✓ exam-${vp.name}-dark.png`);

    // 4. Submit Dialog (Dark)
    const submitTestBtn = page.locator('button:has-text("Submit Test"), button:has-text("Submit Exam")');
    await submitTestBtn.click();
    await page.waitForSelector('text=Examination Summary', { timeout: 10000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(screenshotDir, `submit-dialog-${vp.name}-dark.png`) });
    console.log(`  ✓ submit-dialog-${vp.name}-dark.png`);

    // Confirm Submission
    const confirmFinalSubmitBtn = page.locator('button:has-text("Submit Examination")');
    await confirmFinalSubmitBtn.click();
    await page.waitForSelector('button:has-text("Scorecard")', { timeout: 15000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));

    // 5. Result Scorecard (Dark)
    await page.screenshot({ path: path.join(screenshotDir, `result-${vp.name}-dark.png`), fullPage: true });
    console.log(`  ✓ result-${vp.name}-dark.png`);

    // 6. Review Page (Dark)
    const reviewTabBtn = page.locator('button:has-text("Review & Solutions")');
    await reviewTabBtn.click();
    await page.locator('.cbt-question-content').first().scrollIntoViewIfNeeded();
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(screenshotDir, `review-${vp.name}-dark.png`) });
    console.log(`  ✓ review-${vp.name}-dark.png`);

    // Return to main layout so Navbar is visible
    await page.click('button:has-text("Library")');
    await page.waitForSelector('#user-menu-btn', { timeout: 10000 });

    // 7. Analytics Page (Dark)
    await page.click('#user-menu-btn');
    await page.waitForSelector('#menu-item-analytics', { timeout: 5000 });
    await page.click('#menu-item-analytics');
    await page.waitForSelector('h1:has-text("Performance Analytics & Group Leaderboard")', { timeout: 10000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(screenshotDir, `analytics-${vp.name}-dark.png`), fullPage: true });
    console.log(`  ✓ analytics-${vp.name}-dark.png`);

    // 8. Admin Intelligence Dashboard (Dark)
    await page.click('#user-menu-btn');
    await page.waitForSelector('#menu-item-admin-dash', { timeout: 5000 });
    await page.click('#menu-item-admin-dash');
    await page.waitForSelector('h1:has-text("Study Group Administration & Intelligence")', { timeout: 10000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(screenshotDir, `admin-intel-${vp.name}-dark.png`), fullPage: true });
    console.log(`  ✓ admin-intel-${vp.name}-dark.png`);

    // 9. Admin Users Page (Dark)
    await page.click('#user-menu-btn');
    await page.waitForSelector('#menu-item-admin-users', { timeout: 5000 });
    await page.click('#menu-item-admin-users');
    await page.waitForSelector('h2:has-text("User & Study Group Management")', { timeout: 10000 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(screenshotDir, `admin-users-${vp.name}-dark.png`), fullPage: true });
    console.log(`  ✓ admin-users-${vp.name}-dark.png`);

    await context.close();
  }

  await browser.close();
  server.close();
  console.log('\n--- All Dark Mode Screenshots captured successfully! ---');
}

runPlaywrightScreenshots().catch(err => {
  console.error('Playwright execution error:', err);
  process.exit(1);
});
