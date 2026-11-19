import gzip, json, glob, re, html
from collections import Counter, defaultdict
from pathlib import Path

def count_tag(text, tag):
    if not text:
        return 0, 0
    opens = len(re.findall(rf'<{tag}\b[^>]*>', text, re.I))
    closes = len(re.findall(rf'</{tag}>', text, re.I))
    return opens, closes

trailing_re = re.compile(r'[-–—,\(\[\{0-9]\s*$', re.UNICODE)

unbalanced_div = Counter()
unbalanced_span = Counter()
compressed_text = Counter()
trailing_punct = Counter()

unbalanced_examples = defaultdict(list)
compressed_examples = defaultdict(list)
trailing_examples = defaultdict(list)

test_files = sorted(list(Path('public/data/tests').glob('*/*/*.json.gz')))
print(f"Scanning {len(test_files)} tests...")

for p in test_files:
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    cluster = data.get('template_cluster', 'unknown')
    tid = data.get('id')
    
    for q_idx, q in enumerate(data.get('questions', [])):
        q_id = q.get('id', f'q_{q_idx+1}')
        
        # Check question en/hi
        q_en = q.get('question', {}).get('en') or ''
        q_hi = q.get('question', {}).get('hi') or ''
        
        # (i) Unbalanced tags
        for label, txt in [('q.en', q_en), ('q.hi', q_hi), ('sol', q.get('solution') or '')]:
            o_div, c_div = count_tag(txt, 'div')
            if o_div != c_div:
                unbalanced_div[cluster] += 1
                if len(unbalanced_examples[(cluster, 'div')]) < 5:
                    unbalanced_examples[(cluster, 'div')].append((tid, q_id, label, o_div, c_div, txt[:100]))
            o_sp, c_sp = count_tag(txt, 'span')
            if o_sp != c_sp:
                unbalanced_span[cluster] += 1
                if len(unbalanced_examples[(cluster, 'span')]) < 5:
                    unbalanced_examples[(cluster, 'span')].append((tid, q_id, label, o_sp, c_sp, txt[:100]))
                    
        for opt_idx, opt in enumerate(q.get('options', [])):
            for label, txt in [('opt.en', opt.get('en') or ''), ('opt.hi', opt.get('hi') or '')]:
                o_div, c_div = count_tag(txt, 'div')
                if o_div != c_div:
                    unbalanced_div[cluster] += 1
                    if len(unbalanced_examples[(cluster, 'div')]) < 5:
                        unbalanced_examples[(cluster, 'div')].append((tid, q_id, f"opt{opt_idx}.{label}", o_div, c_div, txt[:100]))
                o_sp, c_sp = count_tag(txt, 'span')
                if o_sp != c_sp:
                    unbalanced_span[cluster] += 1
                    if len(unbalanced_examples[(cluster, 'span')]) < 5:
                        unbalanced_examples[(cluster, 'span')].append((tid, q_id, f"opt{opt_idx}.{label}", o_sp, c_sp, txt[:100]))

        # (iii) Question text ending in - – — , ( [ { or a digit
        for lang_code, q_txt in [('en', q_en), ('hi', q_hi)]:
            if q_txt:
                visible = re.sub(r'<[^>]+>', '', q_txt).strip()
                visible = html.unescape(visible).strip()
                if trailing_re.search(visible):
                    trailing_punct[cluster] += 1
                    if len(trailing_examples[cluster]) < 10:
                        trailing_examples[cluster].append((tid, q_id, lang_code, visible[-40:], visible[:60]))

print("\n=== (i) UNBALANCED <div> COUNTS ===")
for cl, cnt in sorted(unbalanced_div.items()):
    print(f"  {cl}: {cnt}")
print("Total unbalanced <div>:", sum(unbalanced_div.values()))

print("\n=== (i) UNBALANCED <span> COUNTS ===")
for cl, cnt in sorted(unbalanced_span.items()):
    print(f"  {cl}: {cnt}")
print("Total unbalanced <span>:", sum(unbalanced_span.values()))

print("\n=== (iii) QUESTION ENDING IN TRAILING PUNCT/DIGIT ===")
for cl, cnt in sorted(trailing_punct.items()):
    print(f"  {cl}: {cnt}")
print("Total trailing punct:", sum(trailing_punct.values()))
