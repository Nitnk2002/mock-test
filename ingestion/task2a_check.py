import gzip, json, glob, re, html
from pathlib import Path

# 2a. THE PUNDITS Vocab QUIZ 2 and QUIZ 20, Q1 to Q3
print("=== 2a. Vocab QUIZ 2 & 20, Q1-Q3 ===")
vocab_files = []
for p in Path('public/data/tests').glob('*/*/*.json.gz'):
    if 'vocab' in p.name.lower() and ('quiz_2_' in p.name.lower() or 'quiz_20_' in p.name.lower() or 'quiz_2.' in p.name.lower() or 'quiz_20.' in p.name.lower()):
        vocab_files.append(p)

print("Found vocab files:", [f.name for f in vocab_files])
for vf in vocab_files:
    with gzip.open(vf, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    print(f"\n--- {d['title']} ({d['id']}) ---")
    for q in d['questions'][:3]:
        print(f"Q{q.get('id', '?')}:")
        print("  en:", repr(q['question'].get('en')))
        print("  hi:", repr(q['question'].get('hi')))
