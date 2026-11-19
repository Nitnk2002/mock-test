import json, glob, gzip
from collections import Counter

with open('public/data/index.json', encoding='utf-8') as f:
    idx = json.load(f)

sp_tests = [t for t in idx if 'SUPER PRACTICE' in t.get('title', '').upper()]

has_sections_cnt = sum(1 for t in sp_tests if t.get('has_sections'))
sections_sources = Counter(t.get('sections_source') for t in sp_tests)
print(f"Super Practice tests with has_sections: {has_sections_cnt}")
print(f"Sections sources: {dict(sections_sources)}")

# Check raw HTML headers or metadata in sample files
sample_ids = [t['id'] for t in sp_tests[:5]]
print("Sample IDs:", sample_ids)

# Check if any have subject in index
subjs = Counter(t.get('subject') for t in sp_tests)
print("Index subjects:", dict(subjs))
