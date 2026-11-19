"""Task 1: Advanced GK subject_source fix + Current Affairs questions + subject table"""
import json, gzip, re
from pathlib import Path
from collections import Counter

with open('public/data/index.json', 'r', encoding='utf-8') as f:
    index = json.load(f)

# --- Advanced GK tests ---
adv_gk = [t for t in index if 'advanced_gk' in t['id'].lower() or 'Advanced GK' in t.get('title','')]
print(f"Advanced GK tests: {len(adv_gk)}")
for t in adv_gk:
    gz = Path("public")/t['file']
    with gzip.open(gz, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    q_sources = Counter(q.get('subject_source') for q in d['questions'])
    q_subjs   = Counter(q.get('subject') for q in d['questions'])
    print(f"  {t['id']}: {len(d['questions'])} qs, sources={dict(q_sources)}, subjects={dict(q_subjs)}")

# --- Current Affairs tests ---
ca_tests = [t for t in index if t.get('test_type') == 'current_affairs']
print(f"\nCurrent Affairs tests: {len(ca_tests)}")
for t in ca_tests[:3]:
    gz = Path("public")/t['file']
    with gzip.open(gz, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    q_sources = Counter(q.get('subject_source') for q in d['questions'])
    q_subjs   = Counter(q.get('subject') for q in d['questions'])
    print(f"  {t['id']}: {len(d['questions'])} qs, sources={dict(q_sources)}, subjects={dict(q_subjs)}")

# --- Full subject_source table ---
print("\n=== FULL SUBJECT_SOURCE TABLE ===")
src_ctr = Counter()
total_q = 0
for t in index:
    gz = Path("public")/t['file']
    if not gz.exists():
        continue
    with gzip.open(gz, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    for q in d['questions']:
        src_ctr[q.get('subject_source','?')] += 1
        total_q += 1
print(f"Total questions: {total_q}")
for src, cnt in src_ctr.most_common():
    print(f"  {src:15s}: {cnt:7d} ({cnt/total_q*100:.2f}%)")
