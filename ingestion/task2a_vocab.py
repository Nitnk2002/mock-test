"""Task 2a: Vocab QUIZ 2 and QUIZ 20 Q1-Q3 raw vs compiled"""
import json, gzip, re
from pathlib import Path

TAG = re.compile(r'<[^>]+>')

with open('public/data/index.json') as f:
    index = json.load(f)

for quiz_name in ['Vocab - QUIZ 2', 'Vocab - QUIZ 20']:
    t = next((x for x in index if quiz_name in x.get('title','')), None)
    if not t:
        print(f"NOT FOUND: {quiz_name}")
        continue
    with gzip.open(Path("public")/t['file'], 'rt', encoding='utf-8') as f:
        d = json.load(f)
    print(f"\n{'='*60}")
    print(f"Test: {t['title']} ({t['id']})")
    for i, q in enumerate(d['questions'][:3], 1):
        en_text = q['question'].get('en','')
        visible = TAG.sub('', en_text).replace('&nbsp;',' ').strip()
        print(f"  Q{i}:")
        print(f"    RAW (en, 300ch): {en_text[:300]}")
        print(f"    VISIBLE:         {visible[:200]}")
