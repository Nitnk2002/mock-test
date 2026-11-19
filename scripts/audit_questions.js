const Database = require('../server/node_modules/better-sqlite3');
const path = require('path');

const dbPath = path.resolve(__dirname, '../server/data/content.db');
const db = new Database(dbPath, { readonly: true });

function hasVisibleContent(str) {
  if (!str) return false;
  // If it has an img tag, it has visual content
  if (/<img\b[^>]*>/i.test(str)) return true;
  // Strip tags and whitespace to see if there is text
  const text = str.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
  return text.length > 0;
}

console.log('Auditing all questions in content.db...');
const totalQCount = db.prepare('SELECT COUNT(*) as count FROM questions').get().count;
console.log(`Total questions in database: ${totalQCount}`);

const rows = db.prepare(`
  SELECT q.test_id, q.question_index, q.question_en, q.question_hi, q.options_json,
         q.media_missing, q.no_key, t.template_cluster
  FROM questions q
  JOIN tests t ON q.test_id = t.id AND q.test_version = t.version
`).all();

const templateStats = {};
// Templates: T1, T2, T3, T4, T5, etc.

let totalEmptyOptions = 0;
let totalEscapedTagsInStem = 0;
let totalFewerThan2Options = 0;
let totalIssueQuestions = 0;

for (const r of rows) {
  const cluster = r.template_cluster || 'Unknown';
  if (!templateStats[cluster]) {
    templateStats[cluster] = {
      total: 0,
      emptyOptions: 0,
      escapedTagsInStem: 0,
      fewerThan2Options: 0,
      alreadyMediaMissing: 0,
    };
  }
  const stats = templateStats[cluster];
  stats.total++;

  if (r.media_missing === 1) {
    stats.alreadyMediaMissing++;
  }

  // 1. Check options
  let opts = [];
  try {
    opts = JSON.parse(r.options_json || '[]');
  } catch {
    opts = [];
  }

  let hasEmptyOpt = false;
  if (opts.length < 2) {
    stats.fewerThan2Options++;
    totalFewerThan2Options++;
  } else {
    for (const opt of opts) {
      const enText = opt.en || opt.text_en || opt.text || '';
      const hiText = opt.hi || opt.text_hi || '';
      if (!hasVisibleContent(enText) && !hasVisibleContent(hiText)) {
        hasEmptyOpt = true;
        break;
      }
    }
  }

  if (hasEmptyOpt) {
    stats.emptyOptions++;
    totalEmptyOptions++;
  }

  // 2. Check stem for escaped tags: &lt; or literal <br/> as text
  const stem = (r.question_en || '') + ' ' + (r.question_hi || '');
  let hasEscapedTags = false;
  if (stem.includes('&lt;') || stem.includes('&gt;')) {
    hasEscapedTags = true;
  }

  if (hasEscapedTags) {
    stats.escapedTagsInStem++;
    totalEscapedTagsInStem++;
  }

  if (hasEmptyOpt || hasEscapedTags || opts.length < 2) {
    totalIssueQuestions++;
  }
}

console.log('\n================ AUDIT REPORT ================');
console.log(`Total questions scanned: ${totalQCount}`);
console.log(`Questions with empty options: ${totalEmptyOptions}`);
console.log(`Questions with escaped tags in stem (&lt;/&gt;): ${totalEscapedTagsInStem}`);
console.log(`Questions with < 2 options: ${totalFewerThan2Options}`);
console.log(`Total distinct issue questions: ${totalIssueQuestions}`);
console.log('\nBreakdown by Template Cluster:');
console.table(templateStats);
console.log('==============================================\n');
db.close();
