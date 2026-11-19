import json, gzip, glob
from collections import Counter

sec_tuples = Counter()
module2_sections = Counter()

for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    if d.get('category') == 'SSC CGL' and d.get('tier') == 'Tier-2' and d.get('total_questions') == 150:
        if d.get('sections_source') == 'original':
            # Count questions per subject
            qs = d.get('questions', [])
            subj_counts = Counter(q.get('subject') for q in qs)
            tup = (
                subj_counts.get('Quantitative Aptitude', 0),
                subj_counts.get('Reasoning', 0),
                subj_counts.get('English', 0),
                subj_counts.get('General Awareness', 0),
                subj_counts.get('Computer Knowledge', 0)
            )
            sec_tuples[tup] += 1
            
            # Check Module 2 occurrences in sections
            for s in d.get('sections', []):
                s_name = s.get('name', '')
                if 'module 2' in s_name.lower():
                    module2_sections[s_name] += 1

print("=== 70 sectionsData Tests (Quant, Reasoning, English, GA, CK) Tuple Counts ===")
for tup, count in sec_tuples.items():
    print(f"  Tuple (Quant, Reasoning, English, GA, CK) = {tup}: {count} tests")

print("\n=== Module 2 Section Names Found in 70 sectionsData Tests ===")
for s_name, count in module2_sections.items():
    print(f"  {repr(s_name)}: {count}")
