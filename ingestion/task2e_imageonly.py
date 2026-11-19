"""Task 2e: ProMocks Mensuration 3D Q1 content + image-only questions per template"""
import json, gzip, re
from pathlib import Path
from collections import Counter

with open('public/data/index.json') as f:
    index = json.load(f)

# ProMocks Mensuration 3D Quiz - 1
mens = next((t for t in index if 'Mensuration 3D Quiz - 1' in t.get('title','')), None)
if mens:
    with gzip.open(Path("public")/mens['file'], 'rt', encoding='utf-8') as f:
        d = json.load(f)
    q1 = d['questions'][0]
    print(f"ProMocks Mensuration 3D Q1:")
    print(f"  en: {q1['question'].get('en', '')[:300]}")
    print(f"  hi: {q1['question'].get('hi', '')[:300]}")
    # Check for img tag
    combined = (q1['question'].get('en') or '') + (q1['question'].get('hi') or '')
    has_img = '<img' in combined.lower()
    has_text = bool(re.sub(r'<[^>]+>', '', combined).replace('&nbsp;','').strip())
    print(f"  Has <img>: {has_img}, Has visible text: {has_text}")

# Count image-only questions per template
TAG = re.compile(r'<[^>]+>')
image_only = Counter()
total_per_tmpl = Counter()

for t in index:
    cluster = t.get('cluster', 'T?')
    with gzip.open(Path("public")/t['file'], 'rt', encoding='utf-8') as f:
        d = json.load(f)
    for q in d['questions']:
        en = q['question'].get('en') or ''
        hi = q['question'].get('hi') or ''
        combined = en + hi
        total_per_tmpl[cluster] += 1
        has_img = bool(re.search(r'<img\b', combined, re.I))
        visible = TAG.sub('', combined).replace('&nbsp;',' ').strip()
        if has_img and not visible:
            image_only[cluster] += 1

print("\nImage-only questions (no visible text) per template:")
for tmpl in sorted(total_per_tmpl.keys()):
    print(f"  {tmpl}: {image_only.get(tmpl,0)} image-only / {total_per_tmpl[tmpl]} total")
