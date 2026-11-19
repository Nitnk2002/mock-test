import gzip, json, glob, re, html
from collections import Counter

tag_re = re.compile(r'<([a-z0-9]+)\b([^>]*)>', re.I)
attr_re = re.compile(r'([a-z0-9_-]+)\s*=\s*["\']([^"\']*)["\']', re.I)
class_re = re.compile(r'class\s*=\s*["\']([^"\']+)["\']', re.I)

raw_tags = Counter()
comp_tags = Counter()
raw_attrs = Counter()
comp_attrs = Counter()
compiled_classes = Counter()
dropped_tags = Counter()
dropped_attrs = Counter()

total_fields_checked = 0

ALLOWED_TAGS = {
    'p', 'div', 'span', 'br', 'strong', 'b', 'em', 'i', 'u', 'sub', 'sup',
    'table', 'thead', 'tbody', 'tr', 'th', 'td', 'ul', 'ol', 'li',
    'img', 'math', 'annotation', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'msup', 'msub'
}

ALLOWED_ATTRS = {
    'class', 'style', 'src', 'alt', 'width', 'height', 'align', 'border',
    'name', 'mathvariant', 'display', 'lang'
}

for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    for q in d.get('questions', []):
        fields = []
        if q.get('question'):
            fields.extend([q['question'].get('en') or '', q['question'].get('hi') or ''])
        for opt in q.get('options', []):
            if isinstance(opt, dict):
                fields.extend([opt.get('en') or '', opt.get('hi') or ''])
            else:
                fields.append(str(opt))
        if q.get('solution'):
            fields.append(str(q['solution']))
            
        for fld in fields:
            total_fields_checked += 1
            if not fld or '<' not in fld:
                continue
                
            for m in tag_re.finditer(fld):
                tag = m.group(1).lower()
                attr_str = m.group(2)
                raw_tags[tag] += 1
                
                if tag in ALLOWED_TAGS:
                    comp_tags[tag] += 1
                else:
                    dropped_tags[tag] += 1
                    
                for attr_m in attr_re.finditer(attr_str):
                    attr = attr_m.group(1).lower()
                    raw_attrs[attr] += 1
                    if attr in ALLOWED_ATTRS:
                        comp_attrs[attr] += 1
                    else:
                        dropped_attrs[attr] += 1
                        
            for cls_m in class_re.finditer(fld):
                for cls_name in cls_m.group(1).split():
                    compiled_classes[cls_name] += 1

print(f"Total HTML fields checked across all tests: {total_fields_checked}")

print("\n=== TAG HISTOGRAM (Top 20 + Requested Tags) ===")
print(f"{'Tag':12s} | {'Raw Count':12s} | {'Compiled Count':15s} | {'Status'}")
print("-" * 55)
check_tags = ['table', 'sup', 'sub', 'br', 'u', 'strong', 'em', 'img', 'p', 'span', 'div']
for t in check_tags:
    r_c = raw_tags[t]
    c_c = comp_tags[t]
    print(f"{t:12s} | {r_c:12d} | {c_c:15d} | SURVIVED ({c_c})")

print("\n=== DROPPED TAGS ===")
for t, cnt in dropped_tags.most_common(15):
    print(f"  <{t}>: {cnt} dropped")

print("\n=== ATTRIBUTE HISTOGRAM ===")
for a in ['class', 'style', 'src', 'alt', 'width', 'height', 'align', 'border']:
    print(f"  {a:10s} : Raw={raw_attrs[a]:8d} | Compiled={comp_attrs[a]:8d}")

print("\n=== DROPPED ATTRIBUTES ===")
for a, cnt in dropped_attrs.most_common(10):
    print(f"  {a}: {cnt} dropped")

print(f"\n=== ALL COMPILED CLASS NAMES ({len(compiled_classes)} unique) ===")
for cls_name, cnt in compiled_classes.most_common(30):
    print(f"  .{cls_name:30s}: {cnt:6d}")
