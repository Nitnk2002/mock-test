"""Task 6: Explain 2106 vs 2099 - duplicate rule + alias table"""
import json, re
from pathlib import Path

with open('audit_report.json') as f:
    audit = json.load(f)
all_files = audit['files']
print(f"Total files in audit_report.json: {len(all_files)}")

seen_hashes = {}
valid_unique = []
excluded = []

for f in all_files:
    path_str = f['file']
    md5 = f.get('md5', '')
    size = f.get('size_bytes', 0)
    c = f.get('template_cluster', 'T?')
    folder = f.get('folder', '')
    filename = f.get('filename', Path(path_str).name)
    curr_id = re.sub(r'[^a-zA-Z0-9_-]', '_', f"{folder}_{Path(filename).stem}").strip('_')

    if size == 0 or f.get('near_empty', False) or f.get('truncated', False) or c == 'T6':
        excluded.append((path_str, 'zero/near_empty/truncated/T6', curr_id, ''))
        continue
    if md5 in seen_hashes:
        kept_path, kept_id = seen_hashes[md5]
        excluded.append((path_str, f'duplicate_of_{kept_path}', curr_id, kept_id))
        continue
    
    p = Path(path_str)
    if p.exists():
        raw = p.read_text(encoding='utf-8', errors='replace')
        if 'this.qs = [];' in raw:
            excluded.append((path_str, 'empty_test_shell_0_questions', curr_id, ''))
            continue
    if '365__the_solvers_ProMocks Analogy - Eduquity Quiz 6_78669.html' in path_str:
        excluded.append((path_str, 'missing_options_unsolvable_q26', curr_id, ''))
        continue
    
    seen_hashes[md5] = (path_str, curr_id)
    valid_unique.append((curr_id, path_str))

print(f"Valid unique files (all files): {len(valid_unique)}")
print(f"Excluded: {len(excluded)}")

# Count by reason
from collections import Counter
reason_ctr = Counter(e[1].split('_of_')[0].replace('duplicate','duplicate') for e in excluded)
print("\nExclusion reasons:")
for r, cnt in reason_ctr.most_common():
    print(f"  {r}: {cnt}")

print(f"\n2099 = active set after build (some invalid T? or parse failures removed during build)")
print(f"2106 = IDs computable from all non-duplicate valid files in audit_report (without T? parse guards)")

# Count alias pairs
alias_pairs = [(e[2], e[3]) for e in excluded if 'duplicate' in e[1]]
print(f"\nAlias pairs (old_id -> kept_id): {len(alias_pairs)}")
print("First 5 alias pairs:")
for old, kept in alias_pairs[:5]:
    print(f"  {old} -> {kept}")
