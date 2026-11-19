import json, gzip, html, re
from pathlib import Path

def clean_html(raw):
    if not raw: return ''
    txt = html.unescape(raw)
    txt = re.sub(r'<[^>]+>', ' ', txt)
    return re.sub(r'\s+', ' ', txt).strip()

index = json.load(open('public/data/index.json', 'r', encoding='utf-8'))
print(f'Scanning {len(index)} tests...')

suspicious_by_cluster = {'T1': [], 'T2': [], 'T3': [], 'T4': [], 'T5': []}
end_chars = tuple('0123456789,-([{\u2013\u2014')

for t in index:
    c = t.get('cluster')
    gz_path = Path('public') / t['file']
    with gzip.open(gz_path, 'rt', encoding='utf-8') as gz:
        data = json.load(gz)
    for idx, q in enumerate(data['questions']):
        q_obj = q.get('question', {})
        txt = clean_html(q_obj.get('en') or q_obj.get('hi') or '')
        if len(txt) < 40 and txt.endswith(end_chars):
            suspicious_by_cluster[c].append((t['id'], idx+1, txt))

for c, items in suspicious_by_cluster.items():
    print(f'Cluster {c}: {len(items)} questions shorter than 40 chars and ending in digit/comma/hyphen/bracket')
    for ex in items[:10]:
        print(f'   Test: {ex[0]} Q{ex[1]}: "{ex[2]}"')
