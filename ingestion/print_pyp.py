import json, gzip, glob
from pathlib import Path

pyp_titles = []
for p in Path('public/data/tests').glob('*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    if d.get('test_type') == 'previous_year':
        pyp_titles.append((d['id'], d['title'], d.get('total_questions')))

pyp_titles.sort(key=lambda x: x[1])
print(f"Total previous_year tests: {len(pyp_titles)}")
for i, (tid, title, qcnt) in enumerate(pyp_titles):
    print(f"{i+1:3d}. [{qcnt}Q] {title} ({tid})")
