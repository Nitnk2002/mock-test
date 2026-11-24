import sqlite3

conn = sqlite3.connect('server/data/content.db')
cur = conn.cursor()
r1 = cur.execute("DELETE FROM questions WHERE test_id IN (SELECT id FROM tests WHERE category = 'RBE')").rowcount
r2 = cur.execute("DELETE FROM test_sections WHERE test_id IN (SELECT id FROM tests WHERE category = 'RBE')").rowcount
r3 = cur.execute("DELETE FROM test_numbering WHERE test_id IN (SELECT id FROM tests WHERE category = 'RBE')").rowcount
r4 = cur.execute("DELETE FROM tests WHERE category = 'RBE'").rowcount
conn.commit()
conn.close()
print(f"Cleared RBE records: {r4} tests, {r2} sections, {r1} questions, {r3} numbering rows")
