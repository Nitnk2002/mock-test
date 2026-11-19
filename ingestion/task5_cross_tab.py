import json, gzip, glob
from collections import Counter

cat_x_type = Counter()
all_cats = set()
all_types = set()

for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    c = d.get('category', 'Unknown')
    t = d.get('test_type', 'Unknown')
    cat_x_type[(c, t)] += 1
    all_cats.add(c)
    all_types.add(t)

sorted_cats = sorted(all_cats)
sorted_types = sorted(all_types)

print("=== CATEGORY × TEST_TYPE CROSS-TABULATION (2,099 TESTS) ===")
header = f"{'Category':22s} | " + " | ".join(f"{t:15s}" for t in sorted_types) + " | Total"
print(header)
print("-" * len(header))

for c in sorted_cats:
    row_counts = [cat_x_type.get((c, t), 0) for t in sorted_types]
    row_total = sum(row_counts)
    row_str = f"{c:22s} | " + " | ".join(f"{cnt:15d}" for cnt in row_counts) + f" | {row_total}"
    print(row_str)

print("-" * len(header))
col_totals = [sum(cat_x_type.get((c, t), 0) for c in sorted_cats) for t in sorted_types]
print(f"{'TOTAL':22s} | " + " | ".join(f"{tot:15d}" for tot in col_totals) + f" | {sum(col_totals)}")
