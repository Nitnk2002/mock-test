import gzip, json, glob, re, html
from pathlib import Path

t2_questions = []

for p in Path('public/data/tests').glob('*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    if data.get('template_cluster') == 'T2':
        tid = data.get('id')
        title = data.get('title')
        for q_idx, q in enumerate(data.get('questions', [])):
            txt_en = q.get('question', {}).get('en') or ''
            clean_en = re.sub(r'<[^>]+>', '', txt_en).strip()
            clean_en = html.unescape(clean_en).strip()
            if clean_en:
                t2_questions.append((len(clean_en), clean_en, tid, q_idx+1, title))

t2_questions.sort(key=lambda x: x[0])

print("=== 20 SHORTEST QUESTIONS IN T2 ===")
for i, (length, text, tid, qnum, title) in enumerate(t2_questions[:20]):
    print(f"{i+1:2d}. Length={length:2d} chars | Test: {title[:35]} (Q{qnum}) | Text: {repr(text)}")
