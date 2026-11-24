import sqlite3
import os

base_db = 'D:/Backups/content_pre_rbe_2026-11-24.db'
curr_db = 'server/data/content.db'

con_b = sqlite3.connect(base_db)
con_c = sqlite3.connect(curr_db)

print("=== 1. Escaped &lt; Breakdown ===")
# In baseline database (2099 tests):
# Count questions containing '&lt;' by template cluster
q_b = con_b.execute("""
    SELECT t.template_cluster, COUNT(*)
    FROM questions q
    JOIN tests t ON q.test_id = t.id
    WHERE (q.question_en LIKE '%&lt;%' OR q.question_hi LIKE '%&lt;%' OR q.options_json LIKE '%&lt;%' OR q.solution_html LIKE '%&lt;%')
    GROUP BY t.template_cluster
""").fetchall()
print("Baseline questions with &lt; by cluster:")
total_b = 0
for cluster, cnt in q_b:
    print(f"  {cluster}: {cnt}")
    total_b += cnt
print(f"Total baseline questions with &lt;: {total_b}")

# In RBE tests (T6):
q_rbe = con_c.execute("""
    SELECT COUNT(*)
    FROM questions q
    JOIN tests t ON q.test_id = t.id
    WHERE t.category = 'RBE'
      AND (q.question_en LIKE '%&lt;%' OR q.question_hi LIKE '%&lt;%' OR q.options_json LIKE '%&lt;%' OR q.solution_html LIKE '%&lt;%')
""").fetchone()[0]
print(f"Current RBE (T6) questions with &lt;: {q_rbe}")

print("\n=== 2. Database Size and Page Allocation ===")
size_b = os.path.getsize(base_db)
size_c = os.path.getsize(curr_db)
pages_b = con_b.execute("PRAGMA page_count").fetchone()[0]
page_size_b = con_b.execute("PRAGMA page_size").fetchone()[0]
freelist_b = con_b.execute("PRAGMA freelist_count").fetchone()[0]

pages_c = con_c.execute("PRAGMA page_count").fetchone()[0]
page_size_c = con_c.execute("PRAGMA page_size").fetchone()[0]
freelist_c = con_c.execute("PRAGMA freelist_count").fetchone()[0]

print(f"Baseline DB size: {size_b / (1024*1024):.2f} MB ({pages_b} pages of {page_size_b} bytes, freelist={freelist_b})")
print(f"Current DB size:  {size_c / (1024*1024):.2f} MB ({pages_c} pages of {page_size_c} bytes, freelist={freelist_c})")

print("\n=== 3. Sections Count Breakdown ===")
sec_b = con_b.execute("SELECT COUNT(*) FROM test_sections").fetchone()[0]
sec_c = con_c.execute("SELECT COUNT(*) FROM test_sections").fetchone()[0]
sec_rbe = con_c.execute("""
    SELECT COUNT(*)
    FROM test_sections ts
    JOIN tests t ON ts.test_id = t.id
    WHERE t.category = 'RBE'
""").fetchone()[0]
print(f"Baseline test_sections: {sec_b}")
print(f"RBE test_sections:      {sec_rbe}")
print(f"Current total test_sections: {sec_c} (Baseline {sec_b} + RBE {sec_rbe} = {sec_b + sec_rbe})")
