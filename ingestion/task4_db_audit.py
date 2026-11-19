import sqlite3
import json

conn = sqlite3.connect('server/data/content.db')
c = conn.cursor()

# 1. PRAGMAs
c.execute("PRAGMA journal_mode;")
journal_mode = c.fetchone()[0]

c.execute("PRAGMA integrity_check;")
integrity = c.fetchone()[0]

print("==========================================================")
print("  CONTENT.DB HEALTH & STATS AUDIT")
print("==========================================================")
print(f"PRAGMA journal_mode   : {journal_mode}")
print(f"PRAGMA integrity_check: {integrity}")

# 2. Table row counts
tables = ['tests', 'test_sections', 'questions', 'test_aliases']
print("\nRow counts per table:")
for t in tables:
    c.execute(f"SELECT count(*) FROM {t}")
    cnt = c.fetchone()[0]
    print(f"  {t:15s}: {cnt:7d} rows")

# 3. Per-table size using dbstat if available
print("\nPer-table disk size (via dbstat or page calculation):")
try:
    c.execute("""
        SELECT name, sum(pgsize) as total_bytes, count(pageno) as pages
        FROM dbstat
        GROUP BY name
        ORDER BY total_bytes DESC
    """)
    for row in c.fetchall():
        mb = row[1] / (1024 * 1024)
        print(f"  {row[0]:25s}: {mb:7.2f} MB ({row[2]} pages)")
except Exception as e:
    print(f"  dbstat not available ({e}), estimating from row lengths:")
    for t in tables:
        c.execute(f"SELECT count(*) FROM {t}")
        cnt = c.fetchone()[0]
        print(f"  {t:15s}: {cnt} rows")

# 4. Content duplication between en and hi columns
print("\nChecking HTML duplication between en and hi:")
c.execute("SELECT count(*) FROM questions")
total_q = c.fetchone()[0]

# Question text duplicate
c.execute("""
    SELECT count(*) 
    FROM questions 
    WHERE question_en IS NOT NULL 
      AND question_hi IS NOT NULL 
      AND question_en = question_hi 
      AND length(trim(question_en)) > 0
""")
dup_q = c.fetchone()[0]

# Question hi is null / empty
c.execute("""
    SELECT count(*) 
    FROM questions 
    WHERE question_hi IS NULL OR length(trim(question_hi)) = 0
""")
null_hi_q = c.fetchone()[0]

# Options duplicate
c.execute("SELECT options_json FROM questions LIMIT 2000")
sample_opts = c.fetchall()
dup_opts_cnt = 0
for (opts_str,) in sample_opts:
    if opts_str:
        try:
            opts = json.loads(opts_str)
            if all(isinstance(o, dict) and o.get('en') == o.get('hi') and o.get('en') is not None for o in opts):
                dup_opts_cnt += 1
        except:
            pass

print(f"  Total questions: {total_q}")
print(f"  Questions where question_en == question_hi: {dup_q} ({dup_q/total_q*100:.1f}%)")
print(f"  Questions where question_hi is NULL/empty : {null_hi_q} ({null_hi_q/total_q*100:.1f}%)")
print(f"  Sample option check (2000 Qs): {dup_opts_cnt} questions have identical en/hi options ({dup_opts_cnt/2000*100:.1f}%)")

# Check byte sizes of columns
c.execute("""
    SELECT 
        sum(length(question_en)) / (1024*1024.0),
        sum(length(question_hi)) / (1024*1024.0),
        sum(length(options_json)) / (1024*1024.0),
        sum(length(solution_html)) / (1024*1024.0)
    FROM questions
""")
sz_row = c.fetchone()
print(f"\nText data size in questions table:")
print(f"  question_en   : {sz_row[0]:.2f} MB")
print(f"  question_hi   : {sz_row[1]:.2f} MB")
print(f"  options_json  : {sz_row[2]:.2f} MB")
print(f"  solution_html : {sz_row[3]:.2f} MB")

conn.close()
