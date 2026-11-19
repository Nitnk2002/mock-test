"""Task 2d: 20 shortest T2 questions among the 211 flagged ones + raw HTML"""
import json, gzip, re, html
from pathlib import Path
import sys, os

sys.path.insert(0, os.path.abspath('.'))

with open('public/data/index.json') as f:
    index = json.load(f)

TAG_RE = re.compile(r'<[^>]+>')
SUSPECT_END_RE = re.compile(r'[\d,\-\(\[\{]$')

t2_tests = [t for t in index if t.get('cluster') == 'T2']

candidates = []
for t in t2_tests:
    with gzip.open(Path("public")/t['file'], 'rt', encoding='utf-8') as f:
        d = json.load(f)
    for q in d['questions']:
        en_text = q.get('question', {}).get('en') or ''
        plain = TAG_RE.sub('', en_text).strip()
        plain = html.unescape(plain)
        if 0 < len(plain) < 40 and SUSPECT_END_RE.search(plain):
            candidates.append({
                'test': t['id'],
                'q': q['id'],
                'len': len(plain),
                'plain': plain,
                'raw': en_text[:400]
            })

candidates.sort(key=lambda x: x['len'])
print(f"Total T2 suspect questions: {len(candidates)}")
print("\n20 shortest T2 suspect questions:")
for c in candidates[:20]:
    print(f"\nTest: {c['test']}  Q: {c['q']}")
    print(f"  PLAIN: {repr(c['plain'])}")
    print(f"  RAW:   {c['raw'][:200]}")
