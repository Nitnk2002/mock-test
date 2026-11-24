import sqlite3
import hashlib
import json

base_db = 'D:/Backups/content_pre_rbe_2026-11-24.db'
curr_db = 'server/data/content.db'

con_b = sqlite3.connect(base_db)
con_c = sqlite3.connect(curr_db)

# Get the list of 2099 test IDs from baseline
baseline_test_ids = set(r[0] for r in con_b.execute("SELECT id FROM tests").fetchall())
print(f"Baseline tests count: {len(baseline_test_ids)}")

# Query questions from both
# (id, stem, options_json, correct_option_id, marks, negative_marks, solution)
def get_q_data(con, test_ids):
    placeholders = ','.join('?' for _ in test_ids)
    sql = f"""
        SELECT test_id, question_index, question_id_original,
               question_en, question_hi, options_json,
               correct_option_id, marks, negative_marks, solution_html
        FROM questions
        WHERE test_id IN ({placeholders})
        ORDER BY test_id, question_index
    """
    return con.execute(sql, list(test_ids)).fetchall()

print("Fetching questions from baseline DB...")
rows_b = get_q_data(con_b, baseline_test_ids)
print(f"Baseline questions count: {len(rows_b)}")

print("Fetching questions from current DB...")
rows_c = get_q_data(con_c, baseline_test_ids)
print(f"Current DB questions for baseline tests count: {len(rows_c)}")

# Check row counts
if len(rows_b) != len(rows_c):
    print(f"ERROR: Row counts differ! {len(rows_b)} vs {len(rows_c)}")

mismatches = []
hasher_b = hashlib.sha256()
hasher_c = hashlib.sha256()

for rb, rc in zip(rows_b, rows_c):
    # rb: (test_id, q_idx, q_orig_id, en, hi, opt, corr, m, neg, sol)
    # create normalized tuple for hash
    tb = (rb[0], rb[1], rb[3], rb[4], rb[5], rb[6], rb[7], rb[8], rb[9])
    tc = (rc[0], rc[1], rc[3], rc[4], rc[5], rc[6], rc[7], rc[8], rc[9])
    
    hb = hashlib.sha256(repr(tb).encode('utf-8')).hexdigest()
    hc = hashlib.sha256(repr(tc).encode('utf-8')).hexdigest()
    
    hasher_b.update(hb.encode('utf-8'))
    hasher_c.update(hc.encode('utf-8'))
    
    if tb != tc:
        mismatches.append((tb, tc))

print(f"Baseline composite SHA-256: {hasher_b.hexdigest()}")
print(f"Current composite SHA-256:  {hasher_c.hexdigest()}")
print(f"Total question mismatches:   {len(mismatches)}")

if mismatches:
    print("\nFirst 3 mismatches:")
    for m in mismatches[:3]:
        print("BASE:", m[0])
        print("CURR:", m[1])
