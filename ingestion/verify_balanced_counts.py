import json, gzip, glob, re
from pathlib import Path
from test_balancer import balance_html

unbalanced_div = 0
unbalanced_span = 0
total_checked = 0

sample_files = sorted(glob.glob('public/data/tests/*/*/*.json.gz'))[:100]
print(f"Testing HTML balancer on 100 tests...")

for p in sample_files:
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    for q in data.get('questions', []):
        for field in [q.get('question', {}).get('en'), q.get('question', {}).get('hi'), q.get('solution')]:
            if field:
                balanced = balance_html(field)
                o_d = len(re.findall(r'<div\b', balanced))
                c_d = len(re.findall(r'</div>', balanced))
                if o_d != c_d:
                    unbalanced_div += 1
                o_s = len(re.findall(r'<span\b', balanced))
                c_s = len(re.findall(r'</span>', balanced))
                if o_s != c_s:
                    unbalanced_span += 1
                total_checked += 1

print(f"Checked {total_checked} HTML fields.")
print(f"Unbalanced div after balancer: {unbalanced_div}")
print(f"Unbalanced span after balancer: {unbalanced_span}")
