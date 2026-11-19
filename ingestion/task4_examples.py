import sqlite3, json

conn = sqlite3.connect('server/data/content.db')
c = conn.cursor()

c.execute("SELECT test_id, question_index, options_json FROM questions WHERE options_json LIKE '%englishmadhyam.info%' LIMIT 5")
rows = c.fetchall()

print(f"Found {len(rows)} examples:")
for tid, qidx, opts_json in rows:
    opts = json.loads(opts_json)
    print(f"\n--- Test: {tid} Q{qidx} ---")
    for oi, opt in enumerate(opts):
        s = json.dumps(opt, ensure_ascii=False)
        if 'englishmadhyam.info' in s:
            print(f"  Option {oi+1}: {s}")
