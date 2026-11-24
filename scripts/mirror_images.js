#!/usr/bin/env node
/**
 * scripts/mirror_images.js
 * Production-grade bulk image mirroring and content database rewriting utility
 *
 * Capabilities:
 *   1. Reads all distinct image URLs across stems, options, and solutions from content.db.
 *   2. Polite rate-limited downloader (5 concurrent workers, delay, 3 retries with backoff).
 *   3. Magic-byte verification: validates real PNG, JPEG, WebP, GIF; rejects HTML error pages.
 *   4. Content-addressable storage: stores files as server/data/media/<sha256>.
 *   5. Resumable manifest (server/data/media_manifest.json) tracks url -> hash, mime, size, status.
 *   6. Dry-run mode (--dry-run) to inspect counts, domains, and estimated size without downloads.
 *   7. Database rewrite step (--rewrite): backs up content.db, rewrites src URLs to /api/media/<hash>,
 *      flags permanently failed image questions as media_missing = 1, and updates playable totals.
 *
 * Usage:
 *   node scripts/mirror_images.js --dry-run
 *   node scripts/mirror_images.js
 *   node scripts/mirror_images.js --rewrite
 *   node scripts/mirror_images.js --concurrency 5 --delay 100
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { URL } = require('url');

// Paths
const REPO_ROOT = path.resolve(__dirname, '..');
const DB_PATH = path.join(REPO_ROOT, 'server', 'data', 'content.db');
const MEDIA_DIR = path.join(REPO_ROOT, 'server', 'data', 'media');
const MANIFEST_PATH = path.join(REPO_ROOT, 'server', 'data', 'media_manifest.json');

// Command line arguments
const args = process.argv.slice(2);
const IS_DRY_RUN = args.includes('--dry-run');
const DO_REWRITE = args.includes('--rewrite');
let CONCURRENCY = 5;
let DELAY_MS = 100;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--concurrency' && args[i + 1]) {
    CONCURRENCY = Math.max(1, parseInt(args[i + 1], 10));
    i++;
  } else if (args[i] === '--delay' && args[i + 1]) {
    DELAY_MS = Math.max(0, parseInt(args[i + 1], 10));
    i++;
  }
}

// User-Agent: Modern normal browser User-Agent
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// Known dead hosts that must be skipped without fetching and marked dead_image
const KNOWN_DEAD_HOSTS = new Set([
  'www.thepunditsofficial.in',
  'thepunditsofficial.in',
  'thepunditstesting.hranker.com',
  'hranker.com',
  'www.hranker.com',
]);

function isKnownDeadHost(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return KNOWN_DEAD_HOSTS.has(h);
  } catch {
    return false;
  }
}

// Helper: Magic byte sniffing
function sniffImageMime(buffer) {
  if (!buffer || buffer.length < 8) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: 47 49 46 38
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    return 'image/gif';
  }
  // WebP: RIFF .... WEBP
  if (buffer.length >= 12 && buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50) {
    return 'image/webp';
  }
  // Reject HTML error pages
  const prefix = buffer.slice(0, 100).toString('utf8').trim().toLowerCase();
  if (prefix.startsWith('<!doctype') || prefix.startsWith('<html') || prefix.startsWith('<?xml') || prefix.includes('<body')) {
    return null;
  }
  return null;
}

// Load or initialize manifest
function loadManifest() {
  if (fs.existsSync(MANIFEST_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    } catch (e) {
      console.warn('[WARNING] Failed to parse existing manifest, starting fresh:', e.message);
    }
  }
  return {};
}

function saveManifest(manifest) {
  const tmpPath = `${MANIFEST_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2), 'utf8');
  fs.renameSync(tmpPath, MANIFEST_PATH);
}

// Download single URL with retries
function downloadImage(imageUrl, retries = 3) {
  return new Promise((resolve) => {
    let attempt = 0;

    function tryFetch() {
      attempt++;
      let parsedUrl;
      try {
        parsedUrl = new URL(imageUrl);
      } catch (err) {
        return resolve({ success: false, error: `Invalid URL: ${err.message}`, attempts: attempt });
      }

      const client = parsedUrl.protocol === 'https:' ? https : http;
      const reqOptions = {
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Sec-Fetch-Dest': 'image',
          'Sec-Fetch-Mode': 'no-cors',
          'Sec-Fetch-Site': 'cross-site',
        },
        timeout: 15000,
      };

      const req = client.request(parsedUrl, reqOptions, (res) => {
        // Handle HTTP redirects (up to 3)
        if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
          try {
            const redirectedUrl = new URL(res.headers.location, imageUrl).toString();
            if (redirectedUrl !== imageUrl && attempt <= 3) {
              return downloadImage(redirectedUrl, retries - 1).then(resolve);
            }
          } catch {}
        }

        if (res.statusCode !== 200) {
          if (attempt < retries && [429, 500, 502, 503, 504].includes(res.statusCode)) {
            const backoffMs = attempt * 1000;
            return setTimeout(tryFetch, backoffMs);
          }
          return resolve({ success: false, error: `HTTP ${res.statusCode}`, attempts: attempt });
        }

        const chunks = [];
        let totalBytes = 0;
        const maxBytes = 10 * 1024 * 1024; // 10MB limit

        res.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            req.destroy();
            return resolve({ success: false, error: 'File size exceeded 10MB limit', attempts: attempt });
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          const mime = sniffImageMime(buffer);
          if (!mime) {
            return resolve({ success: false, error: 'Invalid image format or HTML error page', attempts: attempt });
          }

          const hash = crypto.createHash('sha256').update(buffer).digest('hex');
          resolve({
            success: true,
            hash,
            mime,
            size: buffer.length,
            buffer,
            attempts: attempt,
          });
        });
      });

      req.on('error', (err) => {
        if (attempt < retries) {
          const backoffMs = attempt * 1000;
          return setTimeout(tryFetch, backoffMs);
        }
        resolve({ success: false, error: err.message, attempts: attempt });
      });

      req.on('timeout', () => {
        req.destroy();
        if (attempt < retries) {
          return setTimeout(tryFetch, attempt * 1000);
        }
        resolve({ success: false, error: 'Download timed out (15s)', attempts: attempt });
      });

      req.end();
    }

    tryFetch();
  });
}

async function main() {
  console.log('===============================================================');
  console.log('       SSC MOCK-TEST PLATFORM: BULK IMAGE MIRRORING TOOL       ');
  console.log('===============================================================');
  console.log(` Database:   ${DB_PATH}`);
  console.log(` Media Dir:  ${MEDIA_DIR}`);
  console.log(` Manifest:   ${MANIFEST_PATH}`);
  console.log(` Mode:       ${IS_DRY_RUN ? 'DRY-RUN (Scan & Estimate Only)' : DO_REWRITE ? 'DATABASE REWRITE' : 'DOWNLOAD & MIRROR'}`);
  console.log('===============================================================\n');

  if (!fs.existsSync(DB_PATH)) {
    console.error(`[FATAL] content.db not found at ${DB_PATH}`);
    process.exit(1);
  }

  // Load better-sqlite3 dynamically
  const Database = require(path.join(REPO_ROOT, 'server', 'node_modules', 'better-sqlite3'));
  const db = new Database(DB_PATH, { readonly: !DO_REWRITE });

  // 1. Scan content.db for all distinct image URLs
  console.log('[STEP 1] Scanning content.db for image references...');
  const questions = db.prepare(`
    SELECT test_id, question_index, question_en, question_hi, options_json, solution_html, media_missing
    FROM questions
  `).all();

  const urlMap = new Map(); // url -> Array of { test_id, question_index, field }
  const domainCounts = new Map();

  for (const q of questions) {
    const fields = [
      { name: 'question_en', text: q.question_en },
      { name: 'question_hi', text: q.question_hi },
      { name: 'options_json', text: q.options_json },
      { name: 'solution_html', text: q.solution_html },
    ];

    for (const f of fields) {
      if (!f.text) continue;
      const scanText = f.name === 'options_json' ? f.text.replace(/\\"/g, '"') : f.text;
      const matches = scanText.match(/<img[^>]+src=["'](https?:\/\/[^"'\s>]+)/g);
      if (matches) {
        for (const m of matches) {
          const urlMatch = m.match(/src=["'](https?:\/\/[^"'\s>]+)/);
          if (urlMatch) {
            const rawUrl = urlMatch[1];
            if (!urlMap.has(rawUrl)) {
              urlMap.set(rawUrl, []);
              try {
                const h = new URL(rawUrl).hostname;
                domainCounts.set(h, (domainCounts.get(h) || 0) + 1);
              } catch {}
            }
            urlMap.get(rawUrl).push({ test_id: q.test_id, question_index: q.question_index, field: f.name });
          }
        }
      }
    }
  }

  const distinctUrls = Array.from(urlMap.keys());
  console.log(`Total questions scanned:     ${questions.length}`);
  console.log(`Distinct image URLs found:   ${distinctUrls.length}\n`);

  console.log('Domain Distribution:');
  for (const [domain, count] of domainCounts.entries()) {
    console.log(`  - ${domain.padEnd(35)}: ${count} URLs`);
  }
  console.log('');

  // Estimated Size Calculation (average image size across educational mocks is ~45 KB)
  const avgImageSizeBytes = 45 * 1024;
  const estimatedTotalMB = Number(((distinctUrls.length * avgImageSizeBytes) / (1024 * 1024)).toFixed(1));

  // Check manifest status
  const manifest = loadManifest();
  let alreadyDownloadedCount = 0;
  let alreadyFailedCount = 0;
  let knownDeadHostsCount = 0;
  let manifestUpdated = false;

  for (const url of distinctUrls) {
    if (isKnownDeadHost(url)) {
      knownDeadHostsCount++;
      if (!manifest[url]) {
        manifest[url] = {
          status: 'failed',
          error: 'Known dead host (skipped without fetching)',
          is_dead_host: true,
          downloaded_at: new Date().toISOString(),
          attempts: 0,
        };
        manifestUpdated = true;
      }
    }
    if (manifest[url]) {
      if (manifest[url].status === 'downloaded') alreadyDownloadedCount++;
      else if (manifest[url].status === 'failed') alreadyFailedCount++;
    }
  }

  if (manifestUpdated && !IS_DRY_RUN) {
    saveManifest(manifest);
  }

  const liveRemainingToFetch = Math.max(0, distinctUrls.length - alreadyDownloadedCount - alreadyFailedCount);
  const liveEstimatedMB = Number(((liveRemainingToFetch * avgImageSizeBytes) / (1024 * 1024)).toFixed(1));

  console.log('Current Local Mirror Status:');
  console.log(`  - Total distinct image URLs:   ${distinctUrls.length}`);
  console.log(`  - Known-dead hosts (skipped):  ${knownDeadHostsCount} URLs (thepunditsofficial.in, hranker.com)`);
  console.log(`  - Already downloaded & hashed: ${alreadyDownloadedCount}`);
  console.log(`  - Marked failed previously:    ${alreadyFailedCount}`);
  console.log(`  - Live URLs to fetch:          ${liveRemainingToFetch}`);
  console.log(`  - Estimated download size:     ~${liveEstimatedMB} MB (at ~45 KB/img)\n`);

  // DRY-RUN EXIT
  if (IS_DRY_RUN) {
    console.log('---------------------------------------------------------------');
    console.log(' [DRY-RUN COMPLETE] No downloads or database writes performed.');
    console.log(' Run without --dry-run to start mirroring.');
    console.log('---------------------------------------------------------------');
    db.close();
    return;
  }

  // 2. REWRITE STEP (--rewrite)
  if (DO_REWRITE) {
    console.log('===============================================================');
    console.log(' [REWRITE MODE] Rewriting content.db image references...');
    console.log('===============================================================');

    // Create safety backup
    const backupDbPath = `${DB_PATH}.pre-mirror.bak`;
    console.log(`[BACKUP] Backing up content.db to ${backupDbPath}...`);
    fs.copyFileSync(DB_PATH, backupDbPath);
    console.log('[BACKUP] Backup created successfully.\n');

    let rewrittenUrlsCount = 0;
    let questionsFlaggedMissing = 0;

    const updateQuestionStmt = db.prepare(`
      UPDATE questions
      SET question_en = ?, question_hi = ?, options_json = ?, solution_html = ?, media_missing = ?, unplayable_reason = ?
      WHERE test_id = ? AND question_index = ?
    `);

    const rewriteTx = db.transaction(() => {
      for (const q of questions) {
        let en = q.question_en || '';
        let hi = q.question_hi || '';
        let opt = q.options_json || '';
        let sol = q.solution_html || '';
        let questionHasFailedImage = false;

        const replaceUrlInText = (text) => {
          if (!text) return text;
          return text.replace(/<img([^>]+)src=["'](https?:\/\/[^"'\s>]+)["']([^>]*)>/g, (fullTag, prefix, rawUrl, suffix) => {
            const entry = manifest[rawUrl];
            if (entry && entry.status === 'downloaded' && entry.hash) {
              rewrittenUrlsCount++;
              return `<img${prefix}src="/api/media/${entry.hash}"${suffix}>`;
            } else if (entry && entry.status === 'failed') {
              questionHasFailedImage = true;
              return fullTag;
            }
            return fullTag;
          });
        };

        const newEn = replaceUrlInText(en);
        const newHi = replaceUrlInText(hi);
        let newOpt = opt;
        try {
          const parsedOpts = JSON.parse(opt);
          if (Array.isArray(parsedOpts)) {
            for (const o of parsedOpts) {
              if (o.text) o.text = replaceUrlInText(o.text);
              if (o.en) o.en = replaceUrlInText(o.en);
              if (o.hi) o.hi = replaceUrlInText(o.hi);
            }
            newOpt = JSON.stringify(parsedOpts);
          }
        } catch {
          newOpt = replaceUrlInText(opt);
        }
        const newSol = replaceUrlInText(sol);

        const newMediaMissing = questionHasFailedImage ? 1 : q.media_missing;
        const newUnplayableReason = questionHasFailedImage ? 'dead_image' : q.unplayable_reason;
        if (!q.media_missing && newMediaMissing === 1) {
          questionsFlaggedMissing++;
        }

        updateQuestionStmt.run(newEn, newHi, newOpt, newSol, newMediaMissing, newUnplayableReason, q.test_id, q.question_index);
      }
    });

    console.log('Rewriting question references in content.db...');
    rewriteTx();
    console.log(`  - Image tags rewritten to /api/media/<hash>: ${rewrittenUrlsCount}`);
    console.log(`  - Questions newly flagged media_missing=1:    ${questionsFlaggedMissing}\n`);

    // Recompute playable_questions, playable_marks, scaled durations, and is_hidden
    console.log('Recomputing playable_questions, playable_marks, scaled durations, and is_hidden across tests...');
    const newlyHiddenTests = [];

    const recomputeTx = db.transaction(() => {
      const tests = db.prepare(`
        SELECT id, title, total_questions, duration_seconds, original_duration_seconds, duration_source, is_hidden
        FROM tests
      `).all();

      const statsStmt = db.prepare(`
        SELECT 
          COUNT(CASE WHEN media_missing = 0 AND unplayable_reason IS NULL THEN 1 END) as playable_q,
          COALESCE(SUM(CASE WHEN media_missing = 0 AND unplayable_reason IS NULL AND is_qualifying = 0 THEN marks ELSE 0 END), 0) as playable_m
        FROM questions
        WHERE test_id = ?
      `);

      const updateTestStmt = db.prepare(`
        UPDATE tests
        SET playable_questions = ?,
            playable_marks = ?,
            duration_seconds = ?,
            is_hidden = ?
        WHERE id = ?
      `);

      for (const t of tests) {
        const stats = statsStmt.get(t.id);
        const playableQ = stats.playable_q || 0;
        const playableM = stats.playable_m || 0;

        // Scaled duration: If duration_source == 'estimated', scale proportionally to playable_questions / total_questions
        let newDuration = t.duration_seconds;
        if (t.duration_source === 'estimated' && t.original_duration_seconds > 0 && t.total_questions > 0) {
          newDuration = Math.max(60, Math.round(t.original_duration_seconds * (playableQ / t.total_questions)));
        }

        // Hidden test logic: If missing questions > 50% or 0 playable questions
        const missingCount = t.total_questions - playableQ;
        const missingRatio = t.total_questions > 0 ? (missingCount / t.total_questions) : 0;
        const shouldHide = (missingRatio > 0.50 || playableQ === 0) ? 1 : t.is_hidden;

        if (t.is_hidden === 0 && shouldHide === 1) {
          newlyHiddenTests.push({
            id: t.id,
            title: t.title,
            missing: missingCount,
            total: t.total_questions,
            pct: (missingRatio * 100).toFixed(1),
          });
        }

        updateTestStmt.run(playableQ, playableM, newDuration, shouldHide, t.id);
      }
    });

    recomputeTx();

    console.log(`  - Total tests processed: ${db.prepare('SELECT count(*) as c FROM tests').get().c}`);
    console.log(`  - Newly hidden tests (>50% missing images): ${newlyHiddenTests.length}`);
    if (newlyHiddenTests.length > 0) {
      console.log('\n--- Newly Hidden Tests List ---');
      for (const nh of newlyHiddenTests) {
        console.log(`  * [HIDDEN] ${nh.id}: "${nh.title}" (${nh.missing}/${nh.total} missing questions, ${nh.pct}%)`);
      }
      console.log('-------------------------------\n');
    }

    // Convert content.db to journal_mode=DELETE and VACUUM
    console.log('Optimizing content.db: Converting to journal_mode=DELETE and running VACUUM...');
    db.pragma('journal_mode = DELETE');
    db.exec('VACUUM;');
    console.log('  - journal_mode set to DELETE (Single-file, no -wal or -shm journals needed for read-only mounts).');
    console.log(`  - Pre-mirror safety backup preserved at: ${backupDbPath}`);

    console.log('===============================================================');
    console.log(' [SUCCESS] content.db successfully rewritten, recomputed and vacuumed!');
    console.log('===============================================================');
    db.close();
    return;
  }

  // 3. BULK DOWNLOAD STEP
  if (!fs.existsSync(MEDIA_DIR)) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  }

  const urlsToDownload = distinctUrls.filter((url) => {
    if (manifest[url] && manifest[url].status === 'downloaded') {
      const targetFile = path.join(MEDIA_DIR, manifest[url].hash);
      if (fs.existsSync(targetFile)) return false; // Already mirrored
    }
    return true;
  });

  console.log(`Starting bulk download: ${urlsToDownload.length} images...`);
  console.log(`Concurrency: ${CONCURRENCY} workers | Request Delay: ${DELAY_MS} ms\n`);

  let completedCount = 0;
  let successCount = alreadyDownloadedCount;
  let failedCount = 0;
  let totalBytesMirrored = 0;
  const startTime = Date.now();

  // Worker queue
  let currentIndex = 0;
  async function worker() {
    while (currentIndex < urlsToDownload.length) {
      const index = currentIndex++;
      const url = urlsToDownload[index];

      const res = await downloadImage(url);

      if (res.success) {
        const filePath = path.join(MEDIA_DIR, res.hash);
        if (!fs.existsSync(filePath)) {
          fs.writeFileSync(filePath, res.buffer);
        }
        manifest[url] = {
          status: 'downloaded',
          hash: res.hash,
          mime: res.mime,
          size: res.size,
          downloaded_at: new Date().toISOString(),
          attempts: res.attempts,
        };
        successCount++;
        totalBytesMirrored += res.size;
      } else {
        manifest[url] = {
          status: 'failed',
          error: res.error,
          downloaded_at: new Date().toISOString(),
          attempts: res.attempts,
        };
        failedCount++;
      }

      completedCount++;
      if (completedCount % 50 === 0 || completedCount === urlsToDownload.length) {
        const pct = ((completedCount / urlsToDownload.length) * 100).toFixed(1);
        const mb = (totalBytesMirrored / (1024 * 1024)).toFixed(1);
        process.stdout.write(`\r[PROGRESS] ${completedCount}/${urlsToDownload.length} (${pct}%) | Success: ${successCount} (${mb} MB) | Failed: ${failedCount}   `);
        saveManifest(manifest);
      }

      if (DELAY_MS > 0) {
        await new Promise((r) => setTimeout(r, DELAY_MS));
      }
    }
  }

  const workerPromises = [];
  for (let w = 0; w < CONCURRENCY; w++) {
    workerPromises.push(worker());
  }

  await Promise.all(workerPromises);
  saveManifest(manifest);

  const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
  const totalMB = (totalBytesMirrored / (1024 * 1024)).toFixed(2);

  console.log('\n\n===============================================================');
  console.log('                   MIRRORING EXECUTION REPORT                  ');
  console.log('===============================================================');
  console.log(` Time Elapsed:         ${durationSec} s`);
  console.log(` Total Downloaded:     ${successCount} files`);
  console.log(` Failed Downloads:     ${failedCount} files`);
  console.log(` Total Media on Disk:  ${totalMB} MB`);
  console.log(` Manifest Saved:       ${MANIFEST_PATH}`);
  console.log('===============================================================');
  console.log(' Next Step: Run "node scripts/mirror_images.js --rewrite" to update content.db');
  console.log('===============================================================\n');

  db.close();
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Fatal mirroring failure:', err);
    process.exit(1);
  });
}
