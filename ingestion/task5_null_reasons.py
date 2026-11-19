import json, gzip, glob
from collections import Counter

null_reasons = Counter()

for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    cluster = d.get('template_cluster')
    t_type = d.get('test_type')
    sec_src = d.get('sections_source')
    title = d.get('title')
    cat = d.get('category')
    
    for q in d.get('questions', []):
        if q.get('subject_source') == 'unknown':
            # Diagnose reason
            if sec_src == 'unknown' and t_type in ('full', 'previous_year'):
                reason = "Multi-subject full/PYP test with unknown sections (unsplit)"
            elif sec_src == 'unknown' and t_type in ('topic', 'subject'):
                reason = "Topic/subject test without unambiguous title subject match"
            elif q.get('section') and ('&' in q.get('section') or 'and' in q.get('section').lower()):
                reason = "Composite section without distinguishing subsection label"
            elif q.get('section') in ('General', '', None):
                reason = "Generic section ('General') in multi-subject test"
            else:
                reason = f"Unmapped section label ({q.get('section')[:25]})"
            null_reasons[reason] += 1

print("=== NULL-Subject / Unknown Subject Breakdown (13,390 Questions) ===")
for r, cnt in sorted(null_reasons.items(), key=lambda x: -x[1]):
    print(f"  {r:65s}: {cnt:6d} ({cnt/13390*100:.2f}%)")
print(f"Total unknown: {sum(null_reasons.values())}")
