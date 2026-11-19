import json, gzip, glob, re, html

# 1. 10 T5 PART A-D tests
t5_tests = []
for p in sorted(glob.glob('public/data/tests/*/*/*.json.gz')):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    if d.get('template_cluster') == 'T5' and d.get('total_questions') == 100:
        qs = d.get('questions', [])
        if any(q.get('subject_source') == 'positional' for q in qs):
            t5_tests.append(d)

print(f"Total T5 positional tests found: {len(t5_tests)}")

print("\n==================== 10 T5 PART A-D TESTS ====================")
rule_t5 = "T5 100Q rule: PART A (Q1-25) -> Reasoning, PART B (Q26-50) -> General Awareness, PART C (Q51-75) -> Quantitative Aptitude, PART D (Q76-100) -> English"
print("Rule used:", rule_t5)

for i, t in enumerate(t5_tests[:10]):
    print(f"\n--- T5 Test {i+1}: {t['title']} ({t['id']}) ---")
    qs = t['questions']
    for sec_idx, (q_num, expected_sec, expected_subj) in enumerate([(1, "PART A", "Reasoning"), (26, "PART B", "General Awareness"), (51, "PART C", "Quantitative Aptitude"), (76, "PART D", "English")]):
        q = qs[q_num - 1]
        txt = (q['question'].get('en') or q['question'].get('hi') or '')[:100]
        txt_clean = re.sub(r'<[^>]+>', ' ', txt).strip()
        print(f"  Sec {sec_idx+1} [Q{q_num:02d}]: {expected_sec} -> assigned: {q.get('subject')} (source={q.get('subject_source')}) | Text: {repr(txt_clean[:60])}")

# 2. All 19 Tier-2 Positional Mocks
t2_tests = []
for p in sorted(glob.glob('public/data/tests/*/*/*.json.gz')):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    if d.get('category') == 'SSC CGL' and d.get('tier') == 'Tier-2' and d.get('total_questions') == 150:
        if d.get('sections_source') == 'positional_verified':
            t2_tests.append(d)

print(f"\n==================== ALL 19 TIER-2 POSITIONAL MOCKS ====================")
rule_t2 = "Tier-2 150Q positional rule: Q1-30 -> Section 1: Mathematical Abilities (Quant), Q31-60 -> Section 2: Reasoning (Reasoning), Q61-105 -> Section 3: English (English), Q106-130 -> Section 4: General Awareness (GA), Q131-150 -> Section 5: Computer Knowledge Module (CKM, qualifying=True)"
print("Rule used:", rule_t2)

for i, t in enumerate(t2_tests):
    print(f"\n--- Tier-2 Mock {i+1}: {t['title']} ({t['id']}) ---")
    qs = t['questions']
    check_points = [
        (1, "Section 1", "Quantitative Aptitude"),
        (31, "Section 2", "Reasoning"),
        (61, "Section 3", "English"),
        (106, "Section 4", "General Awareness"),
        (131, "Section 5", "Computer Knowledge")
    ]
    for sec_idx, (q_num, sec_label, exp_subj) in enumerate(check_points):
        q = qs[q_num - 1]
        txt = (q['question'].get('en') or q['question'].get('hi') or '')[:100]
        txt_clean = re.sub(r'<[^>]+>', ' ', txt).strip()
        print(f"  Sec {sec_idx+1} [Q{q_num:03d}]: {sec_label} -> assigned: {q.get('subject')} | Text: {repr(txt_clean[:60])}")
