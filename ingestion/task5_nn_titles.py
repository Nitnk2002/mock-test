import json, gzip, glob, re
from collections import Counter

nn_pattern = re.compile(
    r'^(?:English\s+Comprehension|Quantitative\s+Aptitude|General\s+Intelligence|General\s+Awareness|Computer\s+Knowledge|Maths|Reasoning|English|GA|GS)\s*[-_]?\s*\d+$',
    re.I
)

counts_by_subj_and_type = Counter()

for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    title = d.get('title', '')
    t_type = d.get('test_type', '')
    
    for subj_prefix in ['General Intelligence', 'English Comprehension', 'Quantitative Aptitude', 'Computer Knowledge']:
        if re.match(rf'^{subj_prefix}\s*[-_]?\s*\d+$', title, re.I):
            counts_by_subj_and_type[(subj_prefix, t_type)] += 1

print("=== Counts by test_type for '<Subject> NN' Titles ===")
for (subj, t_type), count in sorted(counts_by_subj_and_type.items()):
    print(f"  {subj:25s} | test_type: {t_type:10s} | {count} tests")
