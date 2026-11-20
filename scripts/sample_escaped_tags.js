const path = require('path');
const Database = require(path.join(__dirname, '../server/node_modules/better-sqlite3'));
const db = new Database(path.join(__dirname, '../server/data/content.db'), { readonly: true });

// Find questions where question_en or question_hi contains &lt;
const questions = db.prepare(`
  SELECT q.test_id, t.title, q.question_index, q.question_en, q.question_hi
  FROM questions q
  JOIN tests t ON q.test_id = t.id
  WHERE q.question_en LIKE '%&lt;%' OR q.question_hi LIKE '%&lt;%'
`).all();

console.log(`Total questions containing '&lt;': ${questions.length}`);

// Pseudo-random deterministic sample of 20
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return function() {
    return (s = s * 16807 % 2147483647) / 2147483647;
  };
}
const rand = seededRandom(12345);
const shuffled = [...questions].sort(() => rand() - 0.5);
const samples = shuffled.slice(0, 20);

const output = [];
for (let i = 0; i < samples.length; i++) {
  const q = samples[i];
  const text = (q.question_en && q.question_en.includes('&lt;')) ? q.question_en : q.question_hi;
  // Extract snippet around &lt;
  const matchIdx = text.indexOf('&lt;');
  const start = Math.max(0, matchIdx - 40);
  const end = Math.min(text.length, matchIdx + 60);
  const snippet = text.slice(start, end).replace(/\s+/g, ' ');

  output.push({
    idx: i + 1,
    testTitle: q.title.slice(0, 35),
    qIdx: q.question_index,
    snippet: snippet
  });
}

console.log('\n--- 20 Random Samples of Genuine &lt; Mathematical/Comparison Operators ---');
console.table(output);
