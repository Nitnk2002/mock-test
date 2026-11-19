import json, gzip, glob

# Check precision of positional rules against ground-truth 'original' labels
# 1. 100Q SSC CGL Tier-1 tests with original section labels
cgl_100_tests = []
for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    if d.get('category') == 'SSC CGL' and d.get('total_questions') == 100:
        qs = d.get('questions', [])
        orig_count = sum(1 for q in qs if q.get('subject_source') == 'original')
        if orig_count == 100:
            cgl_100_tests.append(d)

print(f"Total 100Q SSC CGL tests with 100% original labels: {len(cgl_100_tests)}")

matches_100 = 0
total_100 = 0
for t in cgl_100_tests:
    qs = t['questions']
    for idx, q in enumerate(qs):
        orig_subj = q.get('subject')
        # expected positional subject for Tier-1
        if idx < 25:
            pos_subj = "Reasoning"
        elif idx < 50:
            pos_subj = "General Awareness"
        elif idx < 75:
            pos_subj = "Quantitative Aptitude"
        else:
            pos_subj = "English"
            
        if orig_subj in ("Quant", "Quantitative Aptitude"):
            orig_canon = "Quantitative Aptitude"
        else:
            orig_canon = orig_subj
            
        if orig_canon == pos_subj:
            matches_100 += 1
        total_100 += 1

print(f"Tier-1 100Q Positional Precision: {matches_100}/{total_100} = {matches_100/total_100*100:.2f}%")

# 2. 150Q SSC CGL Tier-2 tests with original section labels (the 70 sectionsData tests)
cgl_150_tests = []
for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    if d.get('category') == 'SSC CGL' and d.get('tier') == 'Tier-2' and d.get('total_questions') == 150:
        if d.get('sections_source') == 'original':
            cgl_150_tests.append(d)

print(f"\nTotal 150Q SSC CGL Tier-2 tests with original section labels: {len(cgl_150_tests)}")

matches_150 = 0
total_150 = 0
for t in cgl_150_tests:
    qs = t['questions']
    for idx, q in enumerate(qs):
        orig_subj = q.get('subject')
        # expected positional subject for Tier-2
        if idx < 30:
            pos_subj = "Quantitative Aptitude"
        elif idx < 60:
            pos_subj = "Reasoning"
        elif idx < 105:
            pos_subj = "English"
        elif idx < 130:
            pos_subj = "General Awareness"
        else:
            pos_subj = "Computer Knowledge"
            
        if orig_subj in ("Quant", "Quantitative Aptitude"):
            orig_canon = "Quantitative Aptitude"
        else:
            orig_canon = orig_subj
            
        if orig_canon == pos_subj:
            matches_150 += 1
        total_150 += 1

print(f"Tier-2 150Q Positional Precision: {matches_150}/{total_150} = {matches_150/total_150*100:.2f}%")
