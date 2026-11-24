import sqlite3
import json
import re
import random
from pathlib import Path

con = sqlite3.connect('server/data/content.db')
random.seed(1337)

# Pick 200 random RBE questions with non-null correct_option_id
# Ensure we include questions with images, hindi, bilingual
q_rows = con.execute("""
    SELECT q.test_id, t.title, q.question_index, q.options_json, q.correct_option_id
    FROM questions q
    JOIN tests t ON q.test_id = t.id
    WHERE t.category = 'RBE' AND q.correct_option_id IS NOT NULL
""").fetchall()

print(f"Total keyed RBE questions: {len(q_rows)}")
sample_200 = random.sample(q_rows, 200)

rbe_folder = Path('RBE MOCKS')
# Cache parsed files
file_cache = {}

def get_raw_questions(test_id):
    # test_id e.g. RBE_MOCKS_270_CHSL_T-2_MOCK_TEST-1
    # Find matching file in RBE MOCKS
    # strip prefix
    stem = test_id.replace('RBE_MOCKS_', '')
    candidates = list(rbe_folder.glob(f"{stem}*.html"))
    if not candidates:
        prefix = stem.split('_')[0]
        candidates = list(rbe_folder.glob(f"{prefix}_*.html"))
    if not candidates:
        return None
    raw_path = candidates[0]
    if raw_path in file_cache:
        return file_cache[raw_path]
    txt = raw_path.read_text(encoding='utf-8', errors='ignore')
    m = re.search(r'(?:const|var|let)\s+quizData\s*=\s*(\{[\s\S]*?\n\s*\});', txt)
    if not m:
        m = re.search(r'(?:const|var|let)\s+testData\s*=\s*(\[[\s\S]*?\n\s*\]);', txt)
    if m:
        raw_json_str = m.group(1).strip()
        fixed = re.sub(r'\\(?![/"\\bfnrtu])', r'\\\\', raw_json_str)
        try:
            data = json.loads(fixed)
            qs = data.get('questions', data if isinstance(data, list) else [])
            file_cache[raw_path] = qs
            return qs
        except:
            return None
    return None

matches = 0
mismatches = 0
comparison_results = []

for idx, (tid, title, qidx, opt_json, db_key) in enumerate(sample_200, 1):
    raw_qs = get_raw_questions(tid)
    if not raw_qs or qidx - 1 >= len(raw_qs):
        continue
    raw_q = raw_qs[qidx - 1]
    raw_ans = str(raw_q.get('answer') or raw_q.get('ans') or '').strip()
    
    # Raw option text at raw answer
    raw_opt_text = ""
    if raw_ans in {"1", "2", "3", "4"}:
        opt_key = f"option{raw_ans}"
        raw_opt_text = raw_q.get(opt_key, "")
    
    # DB option text at db_key
    db_opts = json.loads(opt_json or '[]')
    db_opt_text = ""
    if db_key is not None and 0 <= db_key < len(db_opts):
        db_opt_text = db_opts[db_key].get('text') or db_opts[db_key].get('en') or ""
    
    # Clean both for text comparison
    def clean(s):
        s = re.sub(r'<[^>]+>', ' ', s)
        s = re.sub(r'\s+', ' ', s).strip()
        return s
    
    c_raw = clean(raw_opt_text)
    c_db = clean(db_opt_text)
    
    # Check if raw text matches DB text
    is_match = (c_raw == c_db) or (c_raw in c_db) or (c_db in c_raw)
    # Check image src match if text is empty
    if not is_match and '<img' in raw_opt_text and '<img' in db_opt_text:
        img_raw = re.findall(r'src=["\']([^"\']+)["\']', raw_opt_text)
        img_db = re.findall(r'src=["\']([^"\']+)["\']', db_opt_text)
        if img_raw and img_db and img_raw[0] in img_db[0]:
            is_match = True

    if is_match:
        matches += 1
    else:
        mismatches += 1

    comparison_results.append({
        "sample": idx,
        "test_id": tid,
        "q_index": qidx,
        "raw_answer": raw_ans,
        "db_key": db_key,
        "raw_opt": raw_opt_text[:80],
        "db_opt": db_opt_text[:80],
        "match": is_match
    })

print(f"Results of 200 random RBE questions comparison:")
print(f"  Exact / Clean Matches: {matches}")
print(f"  Mismatches:            {mismatches}")

print("\n--- SAMPLE 20 VERBATIM COMPARISONS ---")
for r in comparison_results[:20]:
    status = "OK" if r["match"] else "MISMATCH"
    print(f"Sample #{r['sample']:<3} [{r['test_id'][:28]}] Q#{r['q_index']:<3} | raw_ans: '{r['raw_answer']}' -> db_key: {r['db_key']} [{status}]")
    print(f"   Raw text: {r['raw_opt']}")
    print(f"   DB  text: {r['db_opt']}")

if mismatches > 0:
    print("\n--- MISMATCHES DETECTED ---")
    for r in [res for res in comparison_results if not res["match"]]:
        print(f"FAIL Sample #{r['sample']} Q#{r['q_index']}: raw='{r['raw_answer']}' db={r['db_key']}")
        print(f"   Raw: {r['raw_opt']}")
        print(f"   DB:  {r['db_opt']}")
