import json, gzip, glob, re

labels_to_check = ["Mathematic Operation", "Series", "Word Formation", "Analogy Quiz", "Order & Ranking"]

print("=== 2 FIRST QUESTIONS FOR REQUESTED LABELS ===")

for target_label in labels_to_check:
    print(f"\n==================== Label: '{target_label}' ====================")
    found_qs = []
    for p in glob.glob('public/data/tests/*/*/*.json.gz'):
        with gzip.open(p, 'rt', encoding='utf-8') as f:
            d = json.load(f)
        tid = d['id']
        title = d['title']
        for q in d.get('questions', []):
            sec = q.get('section', '')
            # Check if target_label is in section or test title
            if target_label.lower() in sec.lower() or target_label.lower() in title.lower():
                txt = q.get('question', {}).get('en') or q.get('question', {}).get('hi') or ''
                txt_clean = re.sub(r'<[^>]+>', ' ', txt).strip()
                found_qs.append((tid, title, q.get('id'), q.get('subject'), txt_clean[:120]))
                if len(found_qs) >= 2:
                    break
        if len(found_qs) >= 2:
            break
            
    for i, (tid, title, qid, subj, text) in enumerate(found_qs[:2]):
        print(f"  Q{i+1} [Test: {title[:35]}, QID: {qid}]: assigned subject = '{subj}'")
        print(f"    Text: {repr(text)}")
