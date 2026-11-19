import gzip, json, glob, re, html
from pathlib import Path

# Load audit report to map test_id to raw file
with open('audit_report.json', 'r', encoding='utf-8') as f:
    audit_files = json.load(f)['files']
file_lookup = {f.get('filename'): f.get('file') for f in audit_files}

targets = [
    ("Calculation Quiz 06", 10, "is"),
    ("Square of double digit numbers", 1, "92"),
    ("Trigonometry - Quiz 1", 18, "=?"),
    ("Algebra - Quiz 2", 8, "?"),
]

print("=== 6 SAMPLES: RAW vs COMPILED HTML ===")

for title_part, qnum, label in targets:
    for p in glob.glob('public/data/tests/*/*/*.json.gz'):
        with gzip.open(p, 'rt', encoding='utf-8') as f:
            d = json.load(f)
        if title_part.lower() in d['title'].lower():
            tid = d['id']
            cq = d['questions'][qnum - 1]
            
            # Find raw file
            raw_rel = None
            for fn, rf in file_lookup.items():
                if fn and fn.replace('.html', '').replace(' ', '_').lower() in tid.lower():
                    raw_rel = rf
                    break
            raw_q = "N/A"
            if raw_rel and Path(raw_rel).exists():
                raw_text = Path(raw_rel).read_text(encoding='utf-8', errors='replace')
                m_qs = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
                if m_qs:
                    try:
                        rqs = json.loads(m_qs.group(1))
                        raw_q = rqs[qnum - 1].get('question')
                    except Exception:
                        pass
            print(f"\n--- Sample: '{label}' ({d['title']}, Q{qnum}) ---")
            print("[RAW HTML]")
            print(raw_q)
            print("\n[COMPILED EN]")
            print(cq['question'].get('en'))
            print("\n[COMPILED HI]")
            print(cq['question'].get('hi'))
            # Check img/math/sup/sub
            tags = re.findall(r'<(img|math|sup|sub)\b[^>]*>', str(cq['question']), re.I)
            print(f"Preserved special tags: {tags}")
            break

# Now find 2 questions ending in '-' or '('
print("\n--- 2 Questions ending in '-' or '(' ---")
dash_found = 0
for p in glob.glob('public/data/tests/*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        d = json.load(f)
    tid = d['id']
    for idx, q in enumerate(d.get('questions', [])):
        en_t = q.get('question', {}).get('en') or ''
        clean_v = re.sub(r'<[^>]+>', '', en_t).strip()
        clean_v = html.unescape(clean_v).strip()
        if (clean_v.endswith('-') or clean_v.endswith('(') or clean_v.endswith('–')) and len(clean_v) > 20:
            # Found one
            raw_rel = None
            for fn, rf in file_lookup.items():
                if fn and fn.replace('.html', '').replace(' ', '_').lower() in tid.lower():
                    raw_rel = rf
                    break
            raw_q = "N/A"
            if raw_rel and Path(raw_rel).exists():
                raw_text = Path(raw_rel).read_text(encoding='utf-8', errors='replace')
                m_qs = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
                if m_qs:
                    try:
                        rqs = json.loads(m_qs.group(1))
                        raw_q = rqs[idx].get('question')
                    except Exception:
                        pass
            ending_char = clean_v[-1]
            print(f"\n--- Sample Ending in '{ending_char}' ({d['title']}, Q{idx+1}) ---")
            print("[RAW HTML]")
            print(raw_q[:400] if raw_q else "None")
            print("\n[COMPILED EN]")
            print(en_t[:400])
            tags = re.findall(r'<(img|math|sup|sub)\b[^>]*>', str(q['question']), re.I)
            print(f"Preserved special tags: {tags}")
            dash_found += 1
            if dash_found >= 2:
                break
    if dash_found >= 2:
        break
