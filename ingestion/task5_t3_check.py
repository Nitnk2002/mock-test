"""Task 5: T3 tests 243_yn6vc_hn and 244_56ro6_en - check active, key_source analysis"""
import json, re
from pathlib import Path

with open('public/data/index.json') as f:
    index = json.load(f)
index_ids = {t['id'] for t in index}

test_ids = [
    "PUNDIT_S_PAID_MOCKS_243_yn6vc_hn_mocks_wallah",
    "PUNDIT_S_PAID_MOCKS_244_56ro6_en_mocks_wallah"
]
for tid in test_ids:
    is_active = tid in index_ids
    print(f"{tid}: active={is_active}")

# If active, examine the unkeyed question
import gzip
for tid in test_ids:
    t = next((x for x in index if x['id'] == tid), None)
    if not t:
        print(f"{tid}: NOT FOUND in index")
        continue
    with gzip.open(Path("public")/t['file'], 'rt', encoding='utf-8') as f:
        d = json.load(f)
    qs = d['questions']
    print(f"\n{tid}: {len(qs)} questions")
    unkeyed = [q for q in qs if q.get('answer_source') in ('solution_text', 'unscored') or q.get('no_key')]
    print(f"  Questions with no embedded key (unscored/solution_text/no_key): {len(unkeyed)}")
    for q in unkeyed:
        print(f"  Q: {q['id']}, answer_source={q.get('answer_source')}, no_key={q.get('no_key')}")
        sol = q.get('solution') or ''
        print(f"  Solution: {sol[:300]}")
        print(f"  Options count: {len(q.get('options',[]))}")
        # Try to extract answer from solution
        import html as html_lib
        text = re.sub(r'<[^>]+>', ' ', sol).strip()
        text = html_lib.unescape(text)
        print(f"  Solution plain: {text[:200]}")
