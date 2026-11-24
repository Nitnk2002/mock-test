import sqlite3
import json

con = sqlite3.connect('server/data/content.db')
rows = con.execute("""
    SELECT q.test_id, t.title, q.question_index, q.question_en, q.options_json, q.correct_option_id, q.solution_html
    FROM questions q
    JOIN tests t ON q.test_id = t.id
    WHERE q.question_en LIKE '%perfectly competitive%' OR q.question_hi LIKE '%perfectly competitive%'
""").fetchall()

print(f"Total questions matching 'perfectly competitive': {len(rows)}")
for r in rows:
    print(f"\nTest ID: {r[0]} | Title: {r[1]} | Q#{r[2]}")
    print(f"Stem: {r[3][:150]}")
    opts = json.loads(r[4] or '[]')
    print("Options:")
    for o in opts:
        print(f"  [{o.get('id')}] {o.get('text')}")
    print(f"Correct Option ID in DB: {r[5]}")
    if r[5] is not None and 0 <= r[5] < len(opts):
        print(f"Text at key: {opts[r[5]].get('text')}")
    print(f"Solution: {r[6]}")
