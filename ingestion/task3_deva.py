"""Task 3: Count questions with mostly-Devanagari in en field + schema analysis"""
import json, gzip, re
from pathlib import Path
from collections import Counter

DEVA = re.compile(r'[\u0900-\u097F]')
TAG = re.compile(r'<[^>]+>')

with open('public/data/index.json') as f:
    index = json.load(f)

mostly_deva_by_tmpl = Counter()
mostly_deva_tests = Counter()
total_by_tmpl = Counter()
examples = []

for t in index:
    cluster = t.get('cluster', 'T?')
    with gzip.open(Path("public")/t['file'], 'rt', encoding='utf-8') as f:
        d = json.load(f)
    test_has_deva_en = False
    for q in d['questions']:
        en = q['question'].get('en') or ''
        hi = q['question'].get('hi')
        total_by_tmpl[cluster] += 1
        if en:
            visible = TAG.sub('', en).strip()
            deva_chars = len(DEVA.findall(visible))
            total_chars = len(re.sub(r'\s', '', visible))
            if total_chars > 10 and deva_chars / max(1, total_chars) > 0.6:
                mostly_deva_by_tmpl[cluster] += 1
                if not test_has_deva_en:
                    mostly_deva_tests[t['id']] += 1
                    test_has_deva_en = True
                if len(examples) < 3:
                    examples.append({
                        'test': t['id'],
                        'q': q['id'],
                        'en': en[:200],
                        'hi': hi,
                        'visible': visible[:100]
                    })

print("Questions with mostly-Devanagari in en field, by template:")
for tmpl in sorted(total_by_tmpl.keys()):
    n = mostly_deva_by_tmpl.get(tmpl, 0)
    print(f"  {tmpl}: {n} / {total_by_tmpl[tmpl]}")
print(f"\nTotal tests with any mostly-Devanagari en: {len(mostly_deva_tests)}")

print("\n3 Before/After examples:")
for ex in examples:
    hi = ex['hi'] or '(null)'
    print(f"  Test: {ex['test']}, Q: {ex['q']}")
    print(f"    en BEFORE: {ex['en'][:150]}")
    print(f"    hi BEFORE: {hi[:100]}")
    print(f"    PROPOSED: en -> null, hi -> (content above)")
