import sqlite3
import json

conn = sqlite3.connect('server/data/content.db')
c = conn.cursor()

# 1. English Madhyam tests
c.execute("SELECT count(*), sum(total_questions) FROM tests WHERE title LIKE 'English Madhyam%'")
row = c.fetchone()
print(f"English Madhyam tests: {row[0]}, questions: {row[1]}")

c.execute("""
    SELECT q.subject, q.subject_source, count(*) 
    FROM questions q 
    JOIN tests t ON q.test_id = t.id 
    WHERE t.title LIKE 'English Madhyam%' 
    GROUP BY q.subject, q.subject_source
""")
print("English Madhyam current question subjects:")
for r in c.fetchall():
    print(f"  {r[0] or 'NULL'} ({r[1]}): {r[2]}")

# 2. 607 Super Practice tests
c.execute("SELECT count(*), sum(total_questions) FROM tests WHERE title LIKE '%SUPER PRACTICE%'")
sp_row = c.fetchone()
print(f"\nSuper Practice tests: {sp_row[0]}, total questions: {sp_row[1]}")

# Check siblings or topics in Super Practice
c.execute("""
    SELECT topic, subject, count(*) 
    FROM tests 
    WHERE title LIKE '%SUPER PRACTICE%' 
    GROUP BY topic, subject 
    LIMIT 20
""")
print("Super Practice sample topics/subjects:")
for r in c.fetchall():
    print(f"  Topic: {r[0]} | Subject: {r[1]} | Count: {r[2]}")

# Check questions inside Super Practice tests: do any questions have original/title subjects?
c.execute("""
    SELECT q.subject, q.subject_source, count(*) 
    FROM questions q 
    JOIN tests t ON q.test_id = t.id 
    WHERE t.title LIKE '%SUPER PRACTICE%' 
    GROUP BY q.subject, q.subject_source
""")
print("\nSuper Practice questions subject breakdown:")
for r in c.fetchall():
    print(f"  {r[0] or 'NULL'} ({r[1]}): {r[2]}")

# Check titles of Super Practice tests
c.execute("SELECT title, total_questions FROM tests WHERE title LIKE '%SUPER PRACTICE%' LIMIT 15")
print("\nSuper Practice 15 sample titles:")
for r in c.fetchall():
    print(f"  {r[0]} ({r[1]} Qs)")

conn.close()

print("\n--- Searching for English Madhyam tests in content.db ---")
conn = sqlite3.connect('server/data/content.db')
c = conn.cursor()
c.execute("SELECT id, title, category, test_type, template_cluster FROM tests WHERE id LIKE '%EM_%' OR title LIKE '%Madhyam%' LIMIT 10")
for r in c.fetchall():
    print(r)

c.execute("SELECT count(*), sum(total_questions) FROM tests WHERE id LIKE '%EM_%' OR title LIKE '%Madhyam%'")
print("Total found:", c.fetchone())

print("\n--- Inspecting T4 tests in content.db ---")
c.execute("SELECT id, title, category, test_type, total_questions FROM tests WHERE template_cluster = 'T4' LIMIT 10")
for r in c.fetchall():
    print(r)
c.execute("SELECT count(*), sum(total_questions) FROM tests WHERE template_cluster = 'T4'")
print("T4 total:", c.fetchone())

print("\n--- Checking raw filenames or original titles for English Madhyam ---")
import glob, gzip
em_tests = []
for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    if 'english madhyam' in d.get('title', '').lower() or 'english madhyam' in p.lower() or d.get('template_cluster') == 'T4':
        em_tests.append((d['id'], d['title'], d.get('template_cluster'), d.get('subject'), len(d['questions'])))

print(f"Total T4/English Madhyam tests: {len(em_tests)}")
for t in em_tests[:10]:
    print(t)

print("\n--- T4 question subject breakdown ---")
c.execute("""
    SELECT q.subject, q.subject_source, count(*)
    FROM questions q
    JOIN tests t ON q.test_id = t.id
    WHERE t.template_cluster = 'T4'
    GROUP BY q.subject, q.subject_source
""")
for r in c.fetchall():
    print("  ", r)
