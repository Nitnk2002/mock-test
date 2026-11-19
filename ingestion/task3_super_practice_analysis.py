import json
import re
from collections import Counter, defaultdict

with open('public/data/index.json', encoding='utf-8') as f:
    index = json.load(f)

# Find Super Practice tests
sp_tests = [t for t in index if 'SUPER PRACTICE' in t.get('title', '').upper()]
print(f"Total tests with 'SUPER PRACTICE' in title: {len(sp_tests)}")

# Group by question count
by_q_cnt = Counter(t['q_count'] for t in sp_tests)
print("Question count distribution:")
for cnt, num in by_q_cnt.most_common():
    print(f"  {cnt:3d} questions: {num:4d} tests")

# Check topics assigned
by_topic = Counter(t.get('topic') for t in sp_tests)
print("\nTopics assigned in index.json:")
for top, num in by_topic.most_common(15):
    print(f"  {str(top):40s}: {num:4d} tests")

# Check subjects assigned in index.json
by_subj = Counter(t.get('subject') for t in sp_tests)
print("\nSubjects assigned in index.json:")
for sub, num in by_subj.most_common():
    print(f"  {str(sub):25s}: {num:4d} tests")

# Check if there are numbered series, e.g. "SUPER PRACTICE N"
numbered = []
unnumbered = []
pattern = re.compile(r'SUPER PRACTICE\s*(\d+)', re.I)
for t in sp_tests:
    m = pattern.search(t['title'])
    if m:
        numbered.append((int(m.group(1)), t))
    else:
        unnumbered.append(t)

print(f"\nNumbered Super Practice tests: {len(numbered)}")
print(f"Unnumbered Super Practice tests: {len(unnumbered)}")

# Sibling analysis:
# Look for other tests from Oliveboard with similar names or same batch
# Check the raw filename or original relative path
with open('audit_report.json', encoding='utf-8') as f:
    audit_files = json.load(f)['files']

audit_map = {x['filename']: x for x in audit_files}

# Check filenames of unnumbered tests
print("\nSample unnumbered Super Practice test filenames:")
for t in unnumbered[:10]:
    print(f"  ID: {t['id']}")
