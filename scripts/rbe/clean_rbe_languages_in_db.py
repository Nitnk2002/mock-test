import sqlite3
import re
import json
from pathlib import Path
from collections import Counter

con = sqlite3.connect('server/data/content.db')
cur = con.cursor()

rbe_folder = Path('RBE MOCKS')
devanagari_re = re.compile(r'[\u0900-\u097F]')
latin_re = re.compile(r'[a-zA-Z]{3,}')

# 1. Get before counts
before_lang = con.execute("SELECT language, COUNT(*) FROM tests WHERE category = 'RBE' GROUP BY language").fetchall()
print("=== BEFORE COUNTS (tests table) ===")
for l, c in before_lang:
    print(f"  {l}: {c}")

rbe_tests = con.execute("SELECT id, title FROM tests WHERE category = 'RBE'").fetchall()

updates_test = []
tests_classified = {"English": 0, "Bilingual": 0, "Hindi": 0}

for t_id, title in rbe_tests:
    stem = t_id.replace('RBE_MOCKS_', '')
    candidates = list(rbe_folder.glob(f"{stem}*.html"))
    if not candidates:
        prefix = stem.split('_')[0]
        candidates = list(rbe_folder.glob(f"{prefix}_*.html"))
    if not candidates:
        continue
    raw_path = candidates[0]
    txt = raw_path.read_text(encoding='utf-8', errors='ignore')
    m = re.search(r'(?:const|var|let)\s+quizData\s*=\s*(\{[\s\S]*?\n\s*\});', txt)
    if not m:
        m = re.search(r'(?:const|var|let)\s+testData\s*=\s*(\[[\s\S]*?\n\s*\]);', txt)
    if not m:
        continue
    raw_json_str = m.group(1).strip()
    fixed = re.sub(r'\\(?![/"\\bfnrtu])', r'\\\\', raw_json_str)
    try:
        data = json.loads(fixed)
        qs = data.get('questions', data if isinstance(data, list) else [])
    except:
        continue

    total_q = len(qs)
    if total_q == 0:
        continue

    both_count = 0
    en_only_count = 0
    hi_only_count = 0

    for q in qs:
        q_text = q.get('question', '')
        opts_text = ' '.join(q.get(f'option{i}', '') for i in range(1, 5))
        combined = q_text + ' ' + opts_text

        has_deva = bool(devanagari_re.search(combined))
        has_lat = bool(latin_re.search(combined))

        if has_deva and has_lat:
            both_count += 1
        elif has_deva:
            hi_only_count += 1
        elif has_lat:
            en_only_count += 1

    # Exact threshold:
    # Bilingual if >= 40% questions contain both Devanagari and Latin
    # Hindi if Devanagari dominant and Latin negligible
    if both_count >= total_q * 0.40:
        assigned_lang = 'Bilingual'
        assigned_langs = json.dumps(['en', 'hi'])
    elif hi_only_count > en_only_count and hi_only_count >= total_q * 0.40:
        assigned_lang = 'Hindi'
        assigned_langs = json.dumps(['hi'])
    else:
        assigned_lang = 'English'
        assigned_langs = json.dumps(['en'])

    tests_classified[assigned_lang] += 1
    updates_test.append((assigned_lang, assigned_langs, t_id))

# Apply tests update
cur.executemany("UPDATE tests SET language = ?, languages = ? WHERE id = ?", updates_test)
con.commit()

print("\n=== AFTER COUNTS (tests table) ===")
for l, c in tests_classified.items():
    print(f"  {l}: {c}")

# Now clean questions table:
# For English-only RBE tests: set question_hi = NULL and options hi = None
print("\nCleaning English-only RBE questions: setting question_hi = NULL where language = 'English'...")
cur.execute("""
    UPDATE questions
    SET question_hi = NULL
    WHERE test_id IN (SELECT id FROM tests WHERE category = 'RBE' AND language = 'English')
""")

# For options_json in English-only tests: ensure options hi is null
en_q_rows = cur.execute("""
    SELECT q.test_id, q.question_index, q.options_json
    FROM questions q
    JOIN tests t ON q.test_id = t.id
    WHERE t.category = 'RBE' AND t.language = 'English'
""").fetchall()

opt_updates = []
for tid, qidx, opt_json in en_q_rows:
    if not opt_json: continue
    opts = json.loads(opt_json)
    changed = False
    for o in opts:
        if o.get('hi') is not None:
            o['hi'] = None
            changed = True
    if changed:
        opt_updates.append((json.dumps(opts), tid, qidx))

if opt_updates:
    cur.executemany("UPDATE questions SET options_json = ? WHERE test_id = ? AND question_index = ?", opt_updates)
    print(f"Cleaned options_json for {len(opt_updates)} English-only questions.")

con.commit()
print("Language reconciliation in database completed successfully.")
con.close()
