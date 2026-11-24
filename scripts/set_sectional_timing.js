#!/usr/bin/env node
/**
 * scripts/set_sectional_timing.js
 *
 * Idempotent, re-runnable. Turns eligible full mocks into REAL sectional-timing tests by writing
 * DEFAULT section durations into content.db:
 *   tests.timing_mode = 'sectional'            (+ tests.sectional_source)
 *   test_sections.duration_seconds             (+ test_sections.duration_source)
 *
 * Default rule:  section_seconds = round(total_seconds * section_playable / total_playable),
 *                remainder added to the LAST section so that sum(sections) == total exactly.
 * Override rule: scripts/sectional_overrides.json (editable) gives exact per-section minutes.
 * Admin overrides stored in users.db (test_overrides) are never touched and always win at runtime.
 *
 * Scope (default): category 'SSC CGL', test_type 'full', sections_source in (original, positional_verified),
 *                  >= 2 sections that contain playable questions.
 * Flags:
 *   --include-rbe        also RBE full mocks whose detected exam is SSC CGL / SSC CPO / SSC CHSL (default OFF)
 *   --dry-run            compute and report, write nothing
 *   --revert             set the scoped tests back to timing_mode='overall' and clear defaults written by this script
 *   --db <path>          content.db path (default server/data/content.db)
 *   --users-db <path>    users.db path, read-only, only to report admin overrides (default server/data/users.db)
 *   --overrides <path>   override table (default scripts/sectional_overrides.json)
 *   --report <path>      write JSON report
 */
const fs = require('fs');
const path = require('path');
const Database = require('../server/node_modules/better-sqlite3');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };

const DB_PATH = path.resolve(opt('--db', path.join(ROOT, 'server', 'data', 'content.db')));
const USERS_DB_PATH = path.resolve(opt('--users-db', path.join(ROOT, 'server', 'data', 'users.db')));
const OVERRIDES_PATH = path.resolve(opt('--overrides', path.join(__dirname, 'sectional_overrides.json')));
const REPORT_PATH = opt('--report', null);
const INCLUDE_RBE = flag('--include-rbe');
const DRY = flag('--dry-run');
const REVERT = flag('--revert');
const RBE_EXAMS = ['SSC CGL', 'SSC CPO', 'SSC CHSL'];
const REAL_SECTION_SOURCES = ['original', 'positional_verified'];

/** Split total seconds proportionally by weights; whole seconds; remainder to the last item. */
function splitProportional(total, weights) {
  const sumW = weights.reduce((a, b) => a + b, 0);
  const out = weights.map((w) => Math.round((total * w) / sumW));
  const used = out.slice(0, -1).reduce((a, b) => a + b, 0);
  out[out.length - 1] = total - used; // remainder to the last section
  return out;
}

function loadOverrides() {
  if (!fs.existsSync(OVERRIDES_PATH)) return [];
  const raw = JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8'));
  return (raw.overrides || []).filter((o) => o && o.enabled !== false);
}

function matchOverride(overrides, test, sectionNames, playableCounts) {
  for (const o of overrides) {
    const m = o.match || {};
    if (m.category && m.category !== test.category) continue;
    if (m.tier && m.tier !== test.tier) continue;
    if (m.exam && m.exam !== test.exam) continue;
    if (m.idRegex && !new RegExp(m.idRegex, 'i').test(test.id)) continue;
    if (m.titleRegex && !new RegExp(m.titleRegex, 'i').test(test.title || '')) continue;
    if (Array.isArray(o.section_question_counts)) {
      if (o.section_question_counts.length !== playableCounts.length) continue;
      if (!o.section_question_counts.every((n, i) => Number(n) === playableCounts[i])) continue;
    }
    if (Array.isArray(o.sections_minutes)) {
      if (o.sections_minutes.length !== sectionNames.length) continue; // layout must match section count
      return { rule: o, seconds: o.sections_minutes.map((mi) => Math.round(Number(mi) * 60)) };
    }
    if (o.sections_minutes_by_name && typeof o.sections_minutes_by_name === 'object') {
      const byName = o.sections_minutes_by_name;
      if (!sectionNames.every((n) => byName[n] !== undefined)) continue;
      return { rule: o, seconds: sectionNames.map((n) => Math.round(Number(byName[n]) * 60)) };
    }
  }
  return null;
}

function ensureColumns(db) {
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  const tc = cols('tests');
  if (!tc.includes('timing_mode')) db.exec("ALTER TABLE tests ADD COLUMN timing_mode TEXT DEFAULT 'overall'");
  if (!tc.includes('sectional_source')) db.exec('ALTER TABLE tests ADD COLUMN sectional_source TEXT');
  const sc = cols('test_sections');
  if (!sc.includes('duration_source')) db.exec('ALTER TABLE test_sections ADD COLUMN duration_source TEXT');
}

function main() {
  if (!fs.existsSync(DB_PATH)) throw new Error(`content.db not found: ${DB_PATH}`);
  const db = new Database(DB_PATH);
  db.pragma('foreign_keys = OFF');
  if (!DRY) ensureColumns(db);
  const hasSrcCols = db.prepare('PRAGMA table_info(tests)').all().some((c) => c.name === 'sectional_source');

  const scopeSql = INCLUDE_RBE
    ? `(t.category = 'SSC CGL' AND t.test_type = 'full') OR (t.category = 'RBE' AND t.test_type = 'full' AND t.exam IN (${RBE_EXAMS.map((e) => `'${e}'`).join(',')}))`
    : `(t.category = 'SSC CGL' AND t.test_type = 'full')`;
  const tests = db.prepare(`
    SELECT t.id, t.version, t.title, t.category, t.test_type, t.exam, t.tier, t.duration_seconds,
           t.sections_source, t.is_hidden, t.playable_questions, t.timing_mode
    FROM tests t WHERE t.is_current = 1 AND (${scopeSql})
    ORDER BY t.category, t.id`).all();

  const secStmt = db.prepare('SELECT section_index, name, first_q, last_q FROM test_sections WHERE test_id = ? AND test_version = ? ORDER BY section_index');
  const playableStmt = db.prepare(`SELECT COUNT(*) AS n FROM questions
    WHERE test_id = ? AND test_version = ? AND question_index BETWEEN ? AND ?
      AND media_missing = 0 AND unplayable_reason IS NULL`);
  const overrides = loadOverrides();

  const report = {
    mode: REVERT ? 'revert' : (DRY ? 'dry-run' : 'apply'), scope: INCLUDE_RBE ? 'SSC CGL full + RBE CGL/CPO/CHSL full' : 'SSC CGL full',
    in_scope: tests.length, switched: 0, switched_by_category: {}, skipped: {}, skipped_tests: [], override_matches: [], samples: [],
    already_sectional_before: 0, admin_overrides_in_scope: [],
  };
  const skip = (t, reason) => {
    report.skipped[reason] = (report.skipped[reason] || 0) + 1;
    report.skipped_tests.push({ id: t.id, category: t.category, sections_source: t.sections_source, reason });
  };

  const updTest = hasSrcCols || !DRY
    ? db.prepare("UPDATE tests SET timing_mode = ?, sectional_source = ? WHERE id = ? AND version = ?") : null;
  const updSec = DRY ? null : db.prepare('UPDATE test_sections SET duration_seconds = ?, duration_source = ? WHERE test_id = ? AND test_version = ? AND section_index = ?');
  const updDur = DRY ? null : db.prepare("UPDATE tests SET duration_seconds = ?, duration_source = 'sectional_override' WHERE id = ? AND version = ?");

  const propSamples = [];
  const ovSamples = [];

  const apply = db.transaction(() => {
    for (const t of tests) {
      if (t.timing_mode === 'sectional') report.already_sectional_before++;

      if (REVERT) {
        if (t.timing_mode === 'sectional' && !DRY) {
          updTest.run('overall', null, t.id, t.version);
          db.prepare("UPDATE test_sections SET duration_seconds = NULL, duration_source = NULL WHERE test_id = ? AND test_version = ? AND duration_source IN ('default_proportional','override_table')").run(t.id, t.version);
          report.switched++;
        }
        continue;
      }

      if (!REAL_SECTION_SOURCES.includes(t.sections_source)) { skip(t, `sections_source='${t.sections_source}' (no real sections: single General section)`); continue; }
      const secs = secStmt.all(t.id, t.version);
      if (secs.length < 2) { skip(t, `only ${secs.length} section row(s)`); continue; }
      const withPlayable = secs.map((s) => ({ ...s, playable: playableStmt.get(t.id, t.version, s.first_q, s.last_q).n }));
      const live = withPlayable.filter((s) => s.playable > 0);
      if (live.length < 2) { skip(t, 'fewer than 2 sections contain playable questions'); continue; }
      if (!t.duration_seconds || t.duration_seconds <= 0) { skip(t, 'no total duration'); continue; }

      const ov = matchOverride(overrides, t, live.map((s) => s.name), live.map((s) => s.playable));
      let seconds; let source; let total = t.duration_seconds;
      if (ov) {
        seconds = ov.seconds; source = 'override_table'; total = seconds.reduce((a, b) => a + b, 0);
        report.override_matches.push({ id: t.id, rule: ov.rule.name || '(unnamed)', minutes: seconds.map((s) => s / 60), total_changed_from: t.duration_seconds !== total ? t.duration_seconds : null });
      } else {
        seconds = splitProportional(t.duration_seconds, live.map((s) => s.playable)); source = 'default_proportional';
      }
      if (seconds.some((s) => s <= 0)) { skip(t, 'a section would get 0 seconds'); continue; }
      if (seconds.reduce((a, b) => a + b, 0) !== total) throw new Error(`Sum mismatch for ${t.id}`);

      if (!DRY) {
        for (const s of withPlayable) {
          const idx = live.findIndex((l) => l.section_index === s.section_index);
          updSec.run(idx >= 0 ? seconds[idx] : 0, idx >= 0 ? source : 'no_playable_questions', t.id, t.version, s.section_index);
        }
        if (ov && total !== t.duration_seconds) updDur.run(total, t.id, t.version);
        updTest.run('sectional', source, t.id, t.version);
      }
      report.switched++;
      report.switched_by_category[t.category] = (report.switched_by_category[t.category] || 0) + 1;
      const sampleEntry = { id: t.id, title: t.title, total_seconds: total, source, sections: live.map((s, i) => ({ name: s.name, playable_questions: s.playable, seconds: seconds[i], minutes: +(seconds[i] / 60).toFixed(2) })) };
      if (ov && ovSamples.length < 2) ovSamples.push(sampleEntry);
      else if (!ov && propSamples.length < 3) propSamples.push(sampleEntry);
    }
  });
  apply();
  report.samples = [...propSamples, ...ovSamples].slice(0, 5);

  if (fs.existsSync(USERS_DB_PATH)) {
    try {
      const u = new Database(USERS_DB_PATH, { readonly: true, fileMustExist: true });
      const ids = new Set(tests.map((t) => t.id));
      report.admin_overrides_in_scope = u.prepare('SELECT test_id, timing_mode FROM test_overrides WHERE timing_mode IS NOT NULL OR section_durations_json IS NOT NULL').all().filter((r) => ids.has(r.test_id));
      u.close();
    } catch { /* users.db optional */ }
  }
  if (!DRY) db.pragma('journal_mode = DELETE');
  db.close();

  console.log(`[set_sectional_timing] mode=${report.mode} scope=${report.scope}`);
  console.log(`  tests in scope:                 ${report.in_scope}`);
  console.log(`  switched to sectional (this run): ${report.switched}   (already sectional before: ${report.already_sectional_before})`);
  console.log(`  per category: ${JSON.stringify(report.switched_by_category)}`);
  console.log(`  skipped: ${JSON.stringify(report.skipped)}`);
  console.log(`  override-table matches: ${report.override_matches.length}`);
  console.log(`  admin overrides (users.db) on in-scope tests (they win at runtime): ${report.admin_overrides_in_scope.length}`);
  for (const s of report.samples) {
    console.log(`  sample ${s.id} total=${s.total_seconds}s [${s.source}]`);
    for (const x of s.sections) console.log(`      ${x.name}: ${x.playable_questions}q -> ${x.seconds}s (${x.minutes} min)`);
  }
  if (REPORT_PATH) fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  return report;
}

if (require.main === module) main();
module.exports = { splitProportional, main };
