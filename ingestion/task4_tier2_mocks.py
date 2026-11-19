"""Task 4: 19 Tier-2 mocks - IDs, boundary checks, marks comparison"""
import json, gzip, re
from pathlib import Path
from collections import Counter

with open('public/data/index.json') as f:
    index = json.load(f)

# The 19 positional_verified tests
t2_19 = [t for t in index if t.get('sections_source') == 'positional_verified']
print(f"Tests with sections_source='positional_verified': {len(t2_19)}")

ENGLISH_TAGGER_WORDS = re.compile(r'\b(?:select|word|sentence|spell|synonym|antonym|fill|blank|passage|grammar|preposition|conjunction|voice|tense|narration|comprehension|idiom|phrase|correction|spotting|error)\b', re.I)
TAG = re.compile(r'<[^>]+>')

print("\n19 Tier-2 Mocks - IDs, Titles, Boundary Checks:")
for t in sorted(t2_19, key=lambda x: x.get('mock_no') or 0):
    with gzip.open(Path("public")/t['file'], 'rt', encoding='utf-8') as f:
        d = json.load(f)
    qs = d['questions']
    
    # Boundary checks
    def en_score(idx):
        q = qs[idx]
        en = TAG.sub('', (q['question'].get('en') or '') + (q['question'].get('hi') or ''))
        return bool(ENGLISH_TAGGER_WORDS.search(en))
    
    # Q30/31: last Quant / first Reasoning
    q30_subj = qs[29].get('subject')
    q31_subj = qs[30].get('subject')
    q30_pass = (q30_subj == 'Quantitative Aptitude')
    q31_pass = (q31_subj == 'Reasoning')
    
    q60_subj = qs[59].get('subject')
    q61_subj = qs[60].get('subject')
    q60_pass = (q60_subj == 'Reasoning')
    q61_pass = (q61_subj == 'English')
    
    q105_subj = qs[104].get('subject')
    q106_subj = qs[105].get('subject')
    q105_pass = (q105_subj == 'English')
    q106_pass = (q106_subj == 'General Awareness')
    
    q130_subj = qs[129].get('subject')
    q131_subj = qs[130].get('subject')
    q130_pass = (q130_subj == 'General Awareness')
    q131_pass = (q131_subj == 'Computer Knowledge')
    
    all_pass = all([q30_pass, q31_pass, q60_pass, q61_pass, q105_pass, q106_pass, q130_pass, q131_pass])
    
    print(f"\n  ID: {t['id']}")
    print(f"  Title: {t['title']}")
    print(f"  Q30={q30_subj}({'PASS' if q30_pass else 'FAIL'}) | Q31={q31_subj}({'PASS' if q31_pass else 'FAIL'})")
    print(f"  Q60={q60_subj}({'PASS' if q60_pass else 'FAIL'}) | Q61={q61_subj}({'PASS' if q61_pass else 'FAIL'})")
    print(f"  Q105={q105_subj}({'PASS' if q105_pass else 'FAIL'}) | Q106={q106_subj}({'PASS' if q106_pass else 'FAIL'})")
    print(f"  Q130={q130_subj}({'PASS' if q130_pass else 'FAIL'}) | Q131={q131_subj}({'PASS' if q131_pass else 'FAIL'})")
    print(f"  OVERALL: {'ALL PASS' if all_pass else 'SOME FAIL'}")
    
    # Marks
    marks_q = Counter((q['marks'], q.get('negative_marks')) for q in qs)
    print(f"  Marks distribution: {dict(marks_q)}")

# 70 sectionsData tests marks
t2_70 = [t for t in index if t.get('sections_source') == 'original' and 
         t.get('tier') == 'Tier-2' and t.get('category') == 'SSC CGL' and
         t.get('q_count') in [150]]
print(f"\n\n70 Tier-2 SSC CGL 150Q tests with original sections: {len(t2_70)}")

marks_combos = Counter()
for t in t2_70:
    with gzip.open(Path("public")/t['file'], 'rt', encoding='utf-8') as f:
        d = json.load(f)
    qs = d['questions']
    combo = Counter((q['marks'], q.get('negative_marks')) for q in qs)
    marks_combos[str(dict(combo))] += 1

print("Distinct marks combinations across 70 sectionsData Tier-2 tests:")
for combo, cnt in marks_combos.most_common():
    print(f"  {cnt} tests: {combo}")
