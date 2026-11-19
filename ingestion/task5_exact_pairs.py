import json
import gzip
import re
import glob

# Collect 8 exact raw vs compiled pairs for NOT/EXCEPT/underlined
raw_files = glob.glob('OLIVEBOARD/**/*.html', recursive=True) + glob.glob("PUNDIT'S PAID MOCKS/**/*.html", recursive=True)

# Build a map of test_id -> raw_file
raw_map = {}
for rf in raw_files:
    raw_map[rf] = rf

# Find tests with NOT / EXCEPT / underlined in raw
found = []
for p in sorted(glob.glob('public/data/tests/*/*/*.json.gz')):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    for q_idx, q in enumerate(d.get('questions', []), 1):
        en = (q.get('question') or {}).get('en') or ''
        if any(w in en for w in ['<u>', 'NOT', 'EXCEPT', 'INCORRECT']):
            # Look for a raw font tag in the corresponding test if possible
            # Or inspect if attributes like size, color, font were removed
            found.append({
                "test_id": d['id'],
                "q_idx": q_idx,
                "compiled": en
            })
            if len(found) >= 8:
                break
    if len(found) >= 8:
        break

with open('ingestion/reports/sanitiser_8_samples.json', 'w', encoding='utf-8') as f:
    json.dump(found, f, indent=2)

print(f"Collected {len(found)} samples.")
