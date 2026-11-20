const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

const testTemplates = {
  T1: 'OLIVEBOARD_1000__SSC_CGL_MOCKS_2025_SSC_SUPER_PRACTICE_156',
  T2: 'OLIVEBOARD_111_OLIVEBOARD_CGL_2025_T-2_MOCK_-1',
  T3: 'PUNDIT_S_PAID_MOCKS_100_a6tmf_hn_mocks_wallah',
  T4: 'OLIVEBOARD_148_EM_CGL_T-1__1',
  T5: 'OLIVEBOARD_10__SSC_CGL_MOCKS_2025_SSC_CGL4'
};

for (const [tpl, testId] of Object.entries(testTemplates)) {
  const q = db.prepare(`SELECT question_index, correct_option_id, marks, negative_marks, options_json FROM questions WHERE test_id = ? LIMIT 1`).get(testId);
  console.log(`\n=== Template ${tpl} (Test ${testId}) ===`);
  console.log(`Question Index: ${q.question_index}, Correct Option ID: ${q.correct_option_id}, Marks: ${q.marks}, Neg: ${q.negative_marks}`);
  console.log(`Options JSON:`, q.options_json.slice(0, 300));
}
