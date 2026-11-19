import json, re
from pathlib import Path
from collections import Counter

with open('audit_report.json', 'r', encoding='utf-8') as f:
    audit_files = json.load(f)['files']

# Exact build.py ID generation logic
id_to_file = {}
seen_hashes = {}

for f in audit_files:
    path_str = f["file"]
    md5 = f.get("md5", "")
    size = f.get("size_bytes", 0)
    c = f.get("template_cluster", "T?")
    folder = f.get("folder", "")
    filename = f.get("filename", Path(path_str).name)
    curr_id = re.sub(r'[^a-zA-Z0-9_-]', '_', f"{folder}_{Path(filename).stem}").strip('_')

    if size == 0 or f.get("near_empty", False) or f.get("truncated", False) or c == "T6":
        continue
    if md5 in seen_hashes:
        continue
    if Path(path_str).exists():
        raw_peek = Path(path_str).read_text(encoding='utf-8', errors='replace')
        if "this.qs = [];" in raw_peek:
            continue
    if "365__the_solvers_ProMocks Analogy - Eduquity Quiz 6_78669.html" in path_str:
        continue

    seen_hashes[md5] = curr_id
    id_to_file[curr_id] = path_str

print(f"Total mapped active unique IDs: {len(id_to_file)}")

with open('public/data/index.json', 'r', encoding='utf-8') as f:
    index = json.load(f)

print(f"Total tests in index.json: {len(index)}")

missing_ids = [t['id'] for t in index if t['id'] not in id_to_file]
print(f"Missing IDs: {len(missing_ids)}")

strict_counts = Counter()
fallback_counts = Counter()
failed_counts = Counter()
mismatches_per_cluster = Counter()

for t in index:
    tid = t['id']
    cluster = t['cluster']
    compiled_q_count = t['q_count']
    raw_path = id_to_file[tid]
    raw_text = Path(raw_path).read_text(encoding='utf-8', errors='replace')
    
    raw_counted = None
    if cluster in ('T1', 'T5'):
        m = re.search(r'this\.qs\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if m:
            arr_str = m.group(1)
            try:
                arr = json.loads(arr_str)
                strict_counts[cluster] += 1
                raw_counted = len(arr)
            except Exception:
                fallback_counts[cluster] += 1
        else:
            failed_counts[cluster] += 1
            
    elif cluster == 'T2':
        m = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if m:
            arr_str = m.group(1)
            try:
                arr = json.loads(arr_str)
                strict_counts[cluster] += 1
                raw_counted = len(arr)
            except Exception:
                fallback_counts[cluster] += 1
        else:
            failed_counts[cluster] += 1
            
    elif cluster == 'T4':
        m = re.search(r'const\s+qs\s*=\s*(\[\s*\{.*?\}\s*\])\s*(?:;\s*ans\s*=|,|;)', raw_text, re.DOTALL)
        if m:
            arr_str = m.group(1)
            try:
                arr = json.loads(arr_str)
                strict_counts[cluster] += 1
                raw_counted = len(arr)
            except Exception:
                fallback_counts[cluster] += 1
        else:
            failed_counts[cluster] += 1
            
    elif cluster == 'T3':
        strict_counts['T3'] += 1
        q_cards = re.findall(r'<div[^>]+class=[\'"][^\'"]*q-card[^\'"]*[\'"][^>]+id=[\'"]q([a-f0-9]+)[\'"]', raw_text, re.I)
        raw_counted = len(q_cards)

    if raw_counted is not None and raw_counted != compiled_q_count:
        mismatches_per_cluster[cluster] += 1

print("\n=== STRICT VS FALLBACK ON ALL 2,099 ACTIVE TESTS ===")
print(f"{'Cluster':8s} | {'Strict json.loads':17s} | {'Fallback':10s} | {'Failed':8s} | {'Total':8s}")
print("-" * 60)
for cl in sorted(set(list(strict_counts.keys()) + list(fallback_counts.keys()))):
    s = strict_counts[cl]
    fb = fallback_counts[cl]
    fl = failed_counts[cl]
    tot = s + fb + fl
    print(f"{cl:8s} | {s:17d} | {fb:10d} | {fl:8d} | {tot:8d}")
print("-" * 60)
tot_s = sum(strict_counts.values())
tot_fb = sum(fallback_counts.values())
tot_fl = sum(failed_counts.values())
print(f"{'TOTAL':8s} | {tot_s:17d} | {tot_fb:10d} | {tot_fl:8d} | {tot_s+tot_fb+tot_fl:8d}")

print("\n=== INDEPENDENT RAW-HTML COUNT CHECK MISMATCHES ===")
for cl in sorted(['T1', 'T2', 'T3', 'T4', 'T5']):
    print(f"  {cl}: {mismatches_per_cluster[cl]} mismatches")
print(f"Total count mismatches: {sum(mismatches_per_cluster.values())}")
