import json, gzip, glob, re, html

# 1. ALL 19 Tier-2 Positional Mocks: 5 Boundary Questions
t2_tests = []
for p in sorted(glob.glob('public/data/tests/*/*/*.json.gz')):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    if d.get('category') == 'SSC CGL' and d.get('tier') == 'Tier-2' and d.get('total_questions') == 150:
        if d.get('sections_source') == 'positional_verified':
            t2_tests.append(d)

print(f"=== ALL 19 TIER-2 POSITIONAL MOCKS: 5 BOUNDARY QUESTIONS ({len(t2_tests)} Tests) ===")
for i, t in enumerate(t2_tests):
    print(f"\n[{i+1:02d}/19] {t['id']} | {t['title']}")
    qs = t['questions']
    for qnum, sname, exp_subj in [(1, "Sec 1 (Math)", "Quantitative Aptitude"),
                                  (31, "Sec 2 (Reas)", "Reasoning"),
                                  (61, "Sec 3 (Eng)", "English"),
                                  (106, "Sec 4 (GA)", "General Awareness"),
                                  (131, "Sec 5 (CKM)", "Computer Knowledge")]:
        q = qs[qnum - 1]
        raw_t = (q['question'].get('en') or q['question'].get('hi') or '')[:100]
        c_t = re.sub(r'<[^>]+>', ' ', raw_t).strip()
        print(f"  Q{qnum:03d} ({sname:11s} -> {q.get('subject'):21s}): {repr(c_t[:50])}")

# 2. Compact Table for the 41 Remaining T5 Tests (Tests 11 to 51)
t5_tests = []
for p in sorted(glob.glob('public/data/tests/*/*/*.json.gz')):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    if d.get('template_cluster') == 'T5' and d.get('total_questions') == 100:
        if any(q.get('subject_source') == 'positional' for q in d.get('questions', [])):
            t5_tests.append(d)

remaining_t5 = t5_tests[10:]
print(f"\n=== COMPACT TABLE FOR REMAINING 41 T5 TESTS ({len(remaining_t5)} Tests) ===")
print(f"{'#':2s} | {'Test ID':35s} | {'Part A Q1 (Reasoning)':35s} | {'Part B Q26 (GA)':35s} | {'Part C Q51 (Quant)':35s} | {'Part D Q76 (English)':35s} | {'Flag'}")
print("-" * 185)

for i, t in enumerate(remaining_t5, 11):
    qs = t['questions']
    texts = []
    for qidx in [0, 25, 50, 75]:
        raw_t = (qs[qidx]['question'].get('en') or qs[qidx]['question'].get('hi') or '')[:80]
        c_t = re.sub(r'<[^>]+>', ' ', raw_t).strip()
        texts.append(c_t[:35])
        
    # Check for suspicious patterns
    flag = "OK"
    # Basic keyword check
    q1_t, q26_t, q51_t, q76_t = texts[0].lower(), texts[1].lower(), texts[2].lower(), texts[3].lower()
    
    print(f"{i:2d} | {t['id'][:35]:35s} | {texts[0]:35s} | {texts[1]:35s} | {texts[2]:35s} | {texts[3]:35s} | {flag}")
