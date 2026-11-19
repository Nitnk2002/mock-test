import gzip, json, glob, re
from pathlib import Path

# Load audit report to map test_id to raw file
with open('audit_report.json', 'r', encoding='utf-8') as f:
    audit_files = json.load(f)['files']
file_lookup = {f.get('filename'): f.get('file') for f in audit_files}

# Find all 89 CGL Tier-2 150Q tests
t2_150_tests = []
for p in Path('public/data/tests').glob('*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    if data.get('category') == 'SSC CGL' and data.get('tier') == 'Tier-2' and data.get('total_questions') == 150:
        t2_150_tests.append(data)

print(f"Total Tier-2 150Q tests: {len(t2_150_tests)}")

# Split into 70 sectionsData vs 19 positional
sections_data_tests = [t for t in t2_150_tests if t.get('sections_source') == 'original']
positional_tests = [t for t in t2_150_tests if t.get('sections_source') in ('positional_verified', 'position_verified')]

print(f"Original sectionsData tests: {len(sections_data_tests)}")
print(f"Positional verified tests: {len(positional_tests)}")

print("\n=== ALL 19 POSITIONAL VERIFIED TIER-2 MOCKS ===")
for i, t in enumerate(positional_tests):
    tid = t['id']
    title = t['title']
    
    # Check boundaries
    qs = t['questions']
    q30_subj = qs[29].get('subject') # Quant (1-30)
    q31_subj = qs[30].get('subject') # Reasoning (31-60)
    q60_subj = qs[59].get('subject') # Reasoning
    q61_subj = qs[60].get('subject') # English (61-105)
    q105_subj = qs[104].get('subject') # English
    q106_subj = qs[105].get('subject') # GA (106-130)
    q130_subj = qs[129].get('subject') # GA
    q131_subj = qs[130].get('subject') # CK (131-150)
    
    pass_boundary = (
        q30_subj == "Quantitative Aptitude" and q31_subj == "Reasoning" and
        q60_subj == "Reasoning" and q61_subj == "English" and
        q105_subj == "English" and q106_subj == "General Awareness" and
        q130_subj == "General Awareness" and q131_subj == "Computer Knowledge"
    )
    status = "PASS" if pass_boundary else "FAIL"
    print(f"{i+1:2d}. {tid} | Title: {title[:40]} | Boundary: {status}")

# Marks comparison
print("\n=== MARKS COMPARISON ===")
print("Positional 19 tests marks patterns:")
pos_marks_patterns = {}
for t in positional_tests:
    m_tuple = tuple((s.get('marks'), s.get('negative'), s.get('qualifying')) for s in t.get('sections', []))
    pos_marks_patterns[m_tuple] = pos_marks_patterns.get(m_tuple, 0) + 1
for pat, count in pos_marks_patterns.items():
    print(f"  Count: {count} tests with section marks: {pat}")

print("\n70 sectionsData tests marks patterns:")
sec_marks_patterns = {}
for t in sections_data_tests:
    m_tuple = tuple((s.get('marks'), s.get('negative'), s.get('qualifying')) for s in t.get('sections', []))
    sec_marks_patterns[m_tuple] = sec_marks_patterns.get(m_tuple, 0) + 1
for pat, count in sec_marks_patterns.items():
    print(f"  Count: {count} tests with section marks: {pat}")
