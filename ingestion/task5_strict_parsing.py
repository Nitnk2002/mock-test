import json, re
from pathlib import Path

# Load audit report to map test_id to raw file
with open('audit_report.json', 'r', encoding='utf-8') as f:
    audit_files = json.load(f)['files']

strict_counts = {}
fallback_counts = {}
failed_counts = {}

# Check all active unique files (excluding duplicates and empty shells)
for f in audit_files:
    if f.get('is_duplicate') or f.get('near_empty') or f.get('size_bytes', 0) == 0:
        continue
    cluster = f.get('template_cluster', 'unknown')
    raw_path = f.get('file')
    if not raw_path or not Path(raw_path).exists():
        continue
    raw_text = Path(raw_path).read_text(encoding='utf-8', errors='replace')
    
    # Check if empty shell
    if "this.qs = [];" in raw_text or "365__the_solvers_ProMocks Analogy - Eduquity Quiz 6_78669.html" in raw_path:
        continue
        
    arr_str = None
    if cluster in ('T1', 'T5'):
        m = re.search(r'this\.qs\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if m:
            arr_str = m.group(1)
    elif cluster == 'T2':
        m = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if m:
            arr_str = m.group(1)
    elif cluster == 'T4':
        m = re.search(r'const\s+qs\s*=\s*(\[\s*\{.*?\}\s*\])\s*(?:;\s*ans\s*=|,|;)', raw_text, re.DOTALL)
        if m:
            arr_str = m.group(1)
    elif cluster == 'T3':
        # T3 uses HTML cards (.q-card)
        strict_counts['T3'] = strict_counts.get('T3', 0) + 1
        continue

    if arr_str is not None:
        try:
            json.loads(arr_str)
            strict_counts[cluster] = strict_counts.get(cluster, 0) + 1
        except Exception:
            fallback_counts[cluster] = fallback_counts.get(cluster, 0) + 1
    else:
        failed_counts[cluster] = failed_counts.get(cluster, 0) + 1

print("=== Strict vs Fallback Array Parsing Counts (All 2,099 Active Tests) ===")
print("Cluster | Strict json.loads | Fallback/json5 | Failed")
all_clusters = sorted(set(list(strict_counts.keys()) + list(fallback_counts.keys()) + list(failed_counts.keys())))
total_strict = 0
total_fb = 0
total_fl = 0
for cl in all_clusters:
    s = strict_counts.get(cl, 0)
    fb = fallback_counts.get(cl, 0)
    fl = failed_counts.get(cl, 0)
    total_strict += s
    total_fb += fb
    total_fl += fl
    print(f"  {cl:8s} | {s:17d} | {fb:14d} | {fl:6d}")
print(f"  {'TOTAL':8s} | {total_strict:17d} | {total_fb:14d} | {total_fl:6d}")
