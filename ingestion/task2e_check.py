import gzip, json, glob, re
from pathlib import Path

# 1. ProMocks Mensuration 3D Q1 content
print("=== ProMocks Mensuration 3D Q1 ===")
for p in Path('public/data/tests').glob('*/*/*.json.gz'):
    if 'mensuration_3d' in p.name.lower() or 'mensuration-3d' in p.name.lower() or 'mensuration 3d' in p.name.lower():
        with gzip.open(p, 'rt', encoding='utf-8') as f:
            d = json.load(f)
        print(f"Found test: {d['title']} ({d['id']})")
        q1 = d['questions'][0]
        print("Q1 en:", repr(q1['question'].get('en')))
        print("Q1 hi:", repr(q1['question'].get('hi')))
        print("Q1 options:", q1.get('options'))
        print("Q1 solution:", repr(q1.get('solution')[:200]))

# 2. Image-only questions count across all templates
print("\n=== Image-only questions across all templates ===")
img_only_counts = {}
img_only_samples = []

for p in Path('public/data/tests').glob('*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    cluster = data.get('template_cluster', 'unknown')
    tid = data.get('id')
    for q_idx, q in enumerate(data.get('questions', [])):
        en_t = q.get('question', {}).get('en') or ''
        hi_t = q.get('question', {}).get('hi') or ''
        comb = en_t + ' ' + hi_t
        clean = re.sub(r'<[^>]+>', '', comb).strip()
        has_img = '<img\b' in comb.lower()
        if len(clean) == 0 and has_img:
            img_only_counts[cluster] = img_only_counts.get(cluster, 0) + 1
            if len(img_only_samples) < 5:
                img_only_samples.append((cluster, tid, q_idx+1, comb[:150]))

print("Image-only counts by cluster:", img_only_counts)
print("Total image-only questions:", sum(img_only_counts.values()))
for s in img_only_samples:
    print("Sample:", s)
