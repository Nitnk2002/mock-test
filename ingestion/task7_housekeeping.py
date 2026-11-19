"""Task 7: Housekeeping checks"""
import json, re
from pathlib import Path

# 1. sections_source values in plan and build.py
plan = Path("C:/Users/Nitra/.gemini/antigravity/brain/84bfb401-e526-4ef0-9d7e-b9ecbbef617e/implementation-plan.md").read_text(encoding='utf-8')
build = Path("ingestion/build.py").read_text(encoding='utf-8')

print("=== sections_source / positional / positional_verified in implementation-plan.md ===")
for i, line in enumerate(plan.splitlines(), 1):
    if any(x in line for x in ['sections_source', 'positional_verified', 'positional']):
        print(f"  L{i}: {line.strip()[:120]}")

print("\n=== sections_source / positional / positional_verified in build.py ===")
for i, line in enumerate(build.splitlines(), 1):
    if any(x in line for x in ['sections_source', 'positional_verified', 'positional']):
        print(f"  L{i}: {line.strip()[:120]}")

# 2. Title "&" regex check - R&D style titles
with open('public/data/index.json') as f:
    index = json.load(f)

print("\n=== Ampersand title regex impact ===")
print("Testing ' & ' clean regex only on '& -' pattern:")
# Current regex: &\s*-\s*|\s*-\s*& -> & 
# Would it wrongly mangle R&D?
test_cases = ["R&D", "R & D", "R&D - Analysis", "Culture, Books & - Awards 1", "Countries & - Capitals 1"]
for tc in test_cases:
    new = re.sub(r'&\s*-\s*|\s*-\s*&', '& ', tc)
    new = re.sub(r'\s*&\s*', ' & ', new)
    new = re.sub(r'\s+', ' ', new).strip()
    changed = tc != new
    print(f"  '{tc}' -> '{new}' {'CHANGED' if changed else 'unchanged'}")

# 3. Culture, Books & Awards / Countries & Capitals title subject
SUBJECT_TITLE_MAP = [
    (re.compile(r'\b(?:quant|quantitative|mathematics|mathematical|maths?|numerical|arithmetic)(?:\s+aptitude)?\b', re.I), 'Quantitative Aptitude'),
    (re.compile(r'\b(?:reasoning|general intelligence|logic|logical)(?:\s+ability)?\b', re.I), 'Reasoning'),
    (re.compile(r'\b(?:english|vocabulary|vocab|comprehension|verbal)(?:\s+language)?\b', re.I), 'English'),
    (re.compile(r'\b(?:general awareness|ga|gk|general knowledge|current affairs|general studies|science|history|polity|geography|economics?|culture|countries|capitals|awards)\b', re.I), 'General Awareness'),
    (re.compile(r'\b(?:computer|cpt|information technology|ckm)\b', re.I), 'Computer Knowledge'),
]
titles_to_check = ["Culture, Books & Awards 1", "Countries & Capitals 1", "Polity & Governance 8", "Science & Tech 3"]
print("\nTitle-to-subject mapping for '&' titles:")
for t in titles_to_check:
    matched = set()
    for pat, subj in SUBJECT_TITLE_MAP:
        if pat.search(t):
            matched.add(subj)
    print(f"  '{t}' -> {matched}")

# 4. Previous year 132 sorted
py_tests = sorted([t['title'] for t in index if t.get('test_type') == 'previous_year'])
print(f"\n132 previous_year titles ({len(py_tests)} found):")
for title in py_tests:
    print(f"  {title}")
