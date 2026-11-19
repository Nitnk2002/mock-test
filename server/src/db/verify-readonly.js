const { getContentDb } = require('./connection');

const db = getContentDb();
if (!db) {
  console.error('FAILED: contentDb is null');
  process.exit(1);
}

// 1. Read verification
const testCount = db.prepare('SELECT count(*) as cnt FROM tests WHERE is_current = 1').get().cnt;
const questionCount = db.prepare('SELECT count(*) as cnt FROM questions').get().cnt;
console.log(`Read verification: ${testCount} tests, ${questionCount} questions in content.db`);

// 2. Read-only enforcement verification
let writeBlocked = false;
try {
  db.prepare(`
    INSERT INTO tests (
      id, version, title, category, test_type, total_questions,
      keyed_questions, total_marks, marks_per_question, negative_marks_per_question,
      duration_seconds, is_current, created_at
    ) VALUES ('test_id_readonly_probe', 99, 'Probe', 'SSC CGL', 'full', 1, 1, 2, 2, 0.5, 60, 1, 'now')
  `).run();
} catch (err) {
  console.log('Expected write failure:', err.message);
  if (err.message.includes('readonly') || err.message.includes('attempt to write a readonly database')) {
    writeBlocked = true;
  }
}

if (!writeBlocked) {
  console.error('FAILED: Write operation was NOT blocked on content.db!');
  process.exit(1);
}

console.log('>>> READ-ONLY VERIFICATION PASSED: Database allows reads and strictly blocks all writes. <<<');
