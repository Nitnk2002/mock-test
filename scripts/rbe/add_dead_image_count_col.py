import sqlite3
import time

con = sqlite3.connect('server/data/content.db')
cur = con.cursor()

cols = [r[1] for r in cur.execute("PRAGMA table_info(tests)").fetchall()]
if 'dead_image_count' not in cols:
    cur.execute("ALTER TABLE tests ADD COLUMN dead_image_count INTEGER DEFAULT 0")
    print("Added dead_image_count column to tests")

cur.execute("""
    UPDATE tests
    SET dead_image_count = (
        SELECT COUNT(*)
        FROM questions q
        WHERE q.test_id = tests.id
          AND (q.unplayable_reason = 'dead_image' OR (q.unplayable_reason IS NULL AND q.media_missing = 1))
    )
""")
con.commit()
print("Populated dead_image_count on all tests.")

# Verify query speed
t0 = time.time()
r = cur.execute("""
    SELECT id, title, dead_image_count
    FROM tests
    WHERE is_current = 1 AND is_hidden = 0
    ORDER BY playable_questions DESC, id DESC
    LIMIT 20 OFFSET 0
""").fetchall()
t1 = time.time()
print(f"Query executed in {(t1 - t0) * 1000:.2f} ms! Returned {len(r)} rows.")

con.close()
