"""Task 2b: Check split_bilingual handles options/solutions with nested spans (fractions)"""
import json, gzip, re
from pathlib import Path

with open('public/data/index.json') as f:
    index = json.load(f)

# Find T1 Tier-2 tests with known fraction questions
tier2_tests = [t for t in index if 'Tier-2' in t.get('id','') and t.get('cluster')=='T1']

TAG = re.compile(r'<[^>]+>')

found_q = 0
found_opt = 0
found_sol = 0

for t in tier2_tests[:30]:
    with gzip.open(Path("public")/t['file'], 'rt', encoding='utf-8') as f:
        d = json.load(f)
    for q in d['questions']:
        en_text = q['question'].get('en','') or ''
        # Has fraction-like nested divs?
        if 'inline-block' in en_text and found_q < 1:
            visible = TAG.sub('', en_text)[:200]
            print(f"[QUESTION nested] Test={t['id']} qid={q['id']}")
            print(f"  RAW:     {en_text[:300]}")
            print(f"  VISIBLE: {visible}")
            found_q += 1
        for i, opt in enumerate(q.get('options',[])):
            opt_en = (opt.get('en') or '')
            if 'inline-block' in opt_en and found_opt < 3:
                vis = TAG.sub('', opt_en)[:100]
                print(f"[OPTION nested] Test={t['id']} qid={q['id']} opt={i}")
                print(f"  RAW:     {opt_en[:300]}")
                print(f"  VISIBLE: {vis}")
                found_opt += 1
        sol = q.get('solution') or ''
        if 'inline-block' in sol and found_sol < 1:
            vis = TAG.sub('', sol)[:200]
            print(f"[SOLUTION nested] Test={t['id']} qid={q['id']}")
            print(f"  RAW:     {sol[:300]}")
            print(f"  VISIBLE: {vis}")
            found_sol += 1
        if found_q >= 1 and found_opt >= 3 and found_sol >= 1:
            break
    if found_q >= 1 and found_opt >= 3 and found_sol >= 1:
        break

if found_opt < 3:
    print(f"\nOnly found {found_opt} nested-span options in first 30 Tier-2 T1 tests.")
