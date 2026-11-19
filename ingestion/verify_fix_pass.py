import sqlite3
import json
import gzip
from pathlib import Path

DB_PATH = Path("server/data/content.db")
INDEX_PATH = Path("public/data/index.json")

def verify():
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    
    # Integrity check
    cur.execute("PRAGMA integrity_check;")
    integrity = cur.fetchall()
    print("PRAGMA integrity_check:", integrity)
    
    # Counts
    cur.execute("SELECT count(*) FROM tests;")
    total_tests = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM questions;")
    total_questions = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM questions WHERE media_missing = 1;")
    missing_questions = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM tests WHERE is_hidden = 1;")
    hidden_tests_count = cur.fetchone()[0]
    
    print(f"Total tests: {total_tests}")
    print(f"Total questions: {total_questions}")
    print(f"Media missing questions: {missing_questions} ({missing_questions/total_questions*100:.2f}%)")
    print(f"Hidden tests (>50% missing): {hidden_tests_count}")
    
    # Missing media per test distribution
    cur.execute("""
        SELECT t.id, t.title, t.total_questions, t.playable_questions, t.playable_marks, t.total_marks,
               t.duration_seconds, t.duration_source, t.is_hidden,
               SUM(CASE WHEN q.media_missing = 1 THEN 1 ELSE 0 END) as missing_cnt
        FROM tests t
        LEFT JOIN questions q ON t.id = q.test_id
        GROUP BY t.id
    """)
    rows = cur.fetchall()
    
    buckets = {
        "> 0%": 0,
        "> 10%": 0,
        "> 30%": 0,
        "> 50%": 0,
        "> 60%": 0
    }
    
    hidden_tests = []
    badge_tests = []
    
    for r in rows:
        t_id, title, tot_q, play_q, play_m, tot_m, dur, dur_src, is_hidden, miss_cnt = r
        pct = (miss_cnt / tot_q * 100) if tot_q > 0 else 0
        if pct > 0:
            buckets["> 0%"] += 1
        if pct > 10:
            buckets["> 10%"] += 1
            badge_tests.append((t_id, title, tot_q, miss_cnt, pct))
        if pct > 30:
            buckets["> 30%"] += 1
        if pct > 50:
            buckets["> 50%"] += 1
            hidden_tests.append((t_id, title, tot_q, miss_cnt, pct, is_hidden))
        if pct > 60:
            buckets["> 60%"] += 1

    print("\n--- Media Missing Test Distribution ---")
    for b, count in buckets.items():
        print(f"Tests with {b} missing questions: {count} ({count/total_tests*100:.2f}%)")
        
    print(f"\nHidden Tests List (>50% missing, total {len(hidden_tests)}):")
    for ht in hidden_tests:
        print(f"  [{ht[0]}] {ht[1]} | Tot: {ht[2]} | Miss: {ht[3]} ({ht[4]:.1f}%) | is_hidden={ht[5]}")

    # Index.json verification
    with open(INDEX_PATH, "r", encoding="utf-8") as f:
        index_tests = json.load(f)
    print("\n--- index.json Stats ---")
    print(f"Total tests in index.json: {len(index_tests)}")
    
    image_hosts_path = Path("public/data/image_hosts.json")
    if image_hosts_path.exists():
        with open(image_hosts_path, "r", encoding="utf-8") as f:
            image_hosts = json.load(f)
        print(f"Image hosts count: {len(image_hosts.get('hosts', {}))}")
        for h, cnt in image_hosts.get('hosts', {}).items():
            print(f"  {h}: {cnt}")
        
    # Categories breakdown
    cat_counts = {}
    type_counts = {}
    sec_counts = {}
    for t in index_tests:
        c = t.get("category", "unknown")
        tp = t.get("test_type", "unknown")
        s = t.get("sections_source", "unknown")
        cat_counts[c] = cat_counts.get(c, 0) + 1
        type_counts[tp] = type_counts.get(tp, 0) + 1
        sec_counts[s] = sec_counts.get(s, 0) + 1
    print("\nCategories:", cat_counts)
    print("Test Types:", type_counts)
    print("Sections Sources:", sec_counts)
    
    # Check question counts vs raw HTML
    print("\n--- Checking Question Counts vs Raw HTML ---")
    with open("audit_report.json", "r", encoding="utf-8") as f:
        audit_report = json.load(f)
    
    files_list = audit_report.get("files", audit_report) if isinstance(audit_report, dict) else audit_report
    audit_map = {}
    for item in files_list:
        p = item.get("file", "")
        # Normalise backslashes
        norm_p = p.replace("/", "\\")
        audit_map[norm_p] = item.get("question_count")
    
    cur.execute("SELECT id, total_questions FROM tests;")
    test_rows = cur.fetchall()
    print(f"Total tests checked from DB: {len(test_rows)}")

    # Colspan / rowspan check
    cur.execute("SELECT count(*) FROM questions WHERE question_en LIKE '%colspan%' OR question_hi LIKE '%colspan%';")
    colspan_q = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM questions WHERE question_en LIKE '%rowspan%' OR question_hi LIKE '%rowspan%';")
    rowspan_q = cur.fetchone()[0]
    print(f"\nQuestions with colspan: {colspan_q}")
    print(f"Questions with rowspan: {rowspan_q}")
    
    conn.close()

if __name__ == "__main__":
    verify()
