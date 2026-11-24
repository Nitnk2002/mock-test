import sqlite3
import re
import json
from pathlib import Path
from collections import Counter

rbe_folder = Path('RBE MOCKS')
con = sqlite3.connect('server/data/content.db')

rbe_tests = con.execute("SELECT id, title, language, languages FROM tests WHERE category = 'RBE'").fetchall()
print(f"Total RBE tests in DB: {len(rbe_tests)}")

devanagari_re = re.compile(r'[\u0900-\u097F]')
latin_re = re.compile(r'[a-zA-Z]{3,}')

results = []

for t_id, title, curr_lang, curr_langs in rbe_tests:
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
        # Check stem
        q_text = q.get('question', '')
        # Check if stem contains Devanagari and Latin
        has_deva = bool(devanagari_re.search(q_text))
        has_lat = bool(latin_re.search(q_text))
        
        # Check options as well
        opts_text = ' '.join(q.get(f'option{i}', '') for i in range(1, 5))
        opts_has_deva = bool(devanagari_re.search(opts_text))
        opts_has_lat = bool(latin_re.search(opts_text))

        is_deva = has_deva or opts_has_deva
        is_lat = has_lat or opts_has_lat

        if is_deva and is_lat:
            both_count += 1
        elif is_deva:
            hi_only_count += 1
        elif is_lat:
            en_only_count += 1

    # Determination:
    # EN+HI if both languages have distinct non-empty text for most questions (>= 50% of questions)
    # OR if title has Hindi and content has Devanagari
    assigned_lang = 'English'
    assigned_langs = ['en']

    if both_count >= total_q * 0.40:
        assigned_lang = 'Bilingual'
        assigned_langs = ['en', 'hi']
    elif hi_only_count > en_only_count and hi_only_count >= total_q * 0.40:
        assigned_lang = 'Hindi'
        assigned_langs = ['hi']
    else:
        assigned_lang = 'English'
        assigned_langs = ['en']

    results.append({
        "id": t_id,
        "title": title,
        "total_q": total_q,
        "both": both_count,
        "en": en_only_count,
        "hi": hi_only_count,
        "assigned_lang": assigned_lang,
        "assigned_langs": assigned_langs,
        "old_lang": curr_lang
    })

print(f"Analyzed {len(results)} tests.")
old_counts = Counter(r['old_lang'] for r in results)
new_counts = Counter(r['assigned_lang'] for r in results)

print("\n--- Before Counts (in DB now) ---")
for k, v in old_counts.items():
    print(f"  {k}: {v}")

print("\n--- After Counts (strictly from real content) ---")
for k, v in new_counts.items():
    print(f"  {k}: {v}")
