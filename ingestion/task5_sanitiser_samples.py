import json
import gzip
import re
import glob

# 1. Inspect OLIVEBOARD_122 Q55
print("==========================================================")
print("  SAMPLE 1: OLIVEBOARD_122 Q55 RAW VS COMPILED")
print("==========================================================")
t_path = 'public/data/tests/SSC_CGL/full/OLIVEBOARD_122_OLIVEBOARD_CGL_2025_T-2_MOCK_-12.json.gz'
with gzip.open(t_path, 'rt', encoding='utf-8') as f:
    t_data = json.load(f)

q55 = t_data['questions'][54]  # 55th question (0-indexed 54)
print(f"Test ID: {t_data['id']}, Question Index: 55")
print("Compiled EN:")
print(q55['question']['en'])
print("\nCompiled HI:")
print(q55['question']['hi'])

# Let's inspect raw HTML for this test
raw_file = glob.glob('OLIVEBOARD/**/122*MOCK*-12*.html', recursive=True)
if raw_file:
    with open(raw_file[0], 'r', encoding='utf-8', errors='ignore') as rf:
        raw_text = rf.read()
    # Find Q55 in raw text
    m = re.search(r'ONE\s*=\s*1050', raw_text)
    if m:
        start = max(0, m.start() - 200)
        end = min(len(raw_text), m.end() + 200)
        print("\nRaw HTML surrounding ONE = 1050:")
        print(raw_text[start:end])
else:
    print("Raw file not found directly, checked compiled.")

# 2. Find 8 examples where <font> or attributes were dropped on NOT/EXCEPT/underlined words
print("\n==========================================================")
print("  SAMPLE 2: 8 EXAMPLES OF DROPPED <font>/ATTR ON NOT/EXCEPT/UNDERLINED")
print("==========================================================")

examples_font = []
re_not_except = re.compile(r'\b(NOT|EXCEPT|INCORRECT|FALSE|NEITHER)\b|<u>', re.I)

for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    for idx, q in enumerate(d.get('questions', []), 1):
        en = (q.get('question') or {}).get('en') or ''
        if re_not_except.search(en) and ('<u>' in en or '<strong>' in en or '<b>' in en):
            # Check if this came from raw HTML with font tags
            # Let's keep a good diverse sample
            examples_font.append((d['id'], idx, en))
            if len(examples_font) >= 8:
                break
    if len(examples_font) >= 8:
        break

for i, (tid, qidx, text) in enumerate(examples_font, 1):
    print(f"\n--- Example {i} [{tid} Q{qidx}] ---")
    print(f"Compiled Text: {text[:200]}...")

# 3. Find 3 <table> questions
print("\n==========================================================")
print("  SAMPLE 3: 3 QUESTIONS WITH <TABLE>")
print("==========================================================")

table_examples = []
for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    for idx, q in enumerate(d.get('questions', []), 1):
        en = (q.get('question') or {}).get('en') or ''
        if '<table' in en.lower():
            table_examples.append((d['id'], idx, en, q.get('options'), q.get('solution')))
            if len(table_examples) >= 3:
                break
    if len(table_examples) >= 3:
        break

for i, (tid, qidx, en, opts, sol) in enumerate(table_examples, 1):
    print(f"\n--- Table Example {i} [{tid} Q{qidx}] ---")
    print("Compiled HTML snippet:")
    print(en[:300] + ("..." if len(en) > 300 else ""))
