import json, gzip, re, html
from pathlib import Path
from collections import Counter

# Build exact id_to_file mapping
with open('audit_report.json', 'r', encoding='utf-8') as f:
    audit_files = json.load(f)['files']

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

with open('public/data/index.json', 'r', encoding='utf-8') as f:
    index = json.load(f)

def norm_vis(text):
    if not text:
        return ""
    t = re.sub(r'<[^>]+>', ' ', str(text))
    t = html.unescape(t)
    t = re.sub(r'\s+', ' ', t).strip()
    return t

def extract_raw_spans(raw_html):
    raw = str(raw_html or "")
    # Check eqt / hqt
    if 'class="eqt"' in raw or 'class="hqt"' in raw:
        m_eqt = re.search(r'<span[^>]+class=[\'"]?eqt[\'"]?[^>]*>(.*?)</span>\s*(?=<span[^>]+class=[\'"]?hqt|\s*$)', raw, re.DOTALL | re.I)
        m_hqt = re.search(r'<span[^>]+class=[\'"]?hqt[\'"]?[^>]*>(.*?)</span>\s*$', raw, re.DOTALL | re.I)
        raw_en = m_eqt.group(1) if m_eqt else raw
        raw_hi = m_hqt.group(1) if m_hqt else raw
        return raw_en, raw_hi
    # Check lang-en / lang-hi
    if 'lang-en' in raw or 'lang-hi' in raw:
        m_en = re.search(r'<div[^>]+class=[\'"][^\'"]*lang-en[^\'"]*[\'"][^>]*>(.*?)</div>', raw, re.DOTALL | re.I)
        m_hi = re.search(r'<div[^>]+class=[\'"][^\'"]*lang-hi[^\'"]*[\'"][^>]*>(.*?)</div>', raw, re.DOTALL | re.I)
        raw_en = m_en.group(1) if m_en else raw
        raw_hi = m_hi.group(1) if m_hi else raw
        return raw_en, raw_hi
    return raw, raw

template_coverage = Counter()
total_en_checked = 0
total_hi_checked = 0

below_95_questions = []

for t in index:
    tid = t['id']
    cluster = t['cluster']
    raw_path = id_to_file[tid]
    raw_text = Path(raw_path).read_text(encoding='utf-8', errors='replace')
    
    raw_qs = []
    if cluster in ('T1', 'T5'):
        m = re.search(r'this\.qs\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if m:
            try:
                raw_qs = json.loads(m.group(1))
            except Exception:
                pass
    elif cluster == 'T2':
        m = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if m:
            try:
                raw_qs = json.loads(m.group(1))
            except Exception:
                pass
    elif cluster == 'T4':
        m = re.search(r'const\s+qs\s*=\s*(\[\s*\{.*?\}\s*\])\s*(?:;\s*ans\s*=|,|;)', raw_text, re.DOTALL)
        if m:
            try:
                raw_qs = json.loads(m.group(1))
            except Exception:
                pass
    elif cluster == 'T3':
        # T3 HTML cards
        q_cards = re.findall(r'<div[^>]+class=[\'"][^\'"]*q-card[^\'"]*[\'"][^>]+id=[\'"]q([a-f0-9]+)[\'"][^>]*>(.*?)'
                             r'(?=<div[^>]+class=[\'"][^\'"]*q-card|\s*</main|\s*<div class="test-controls|\s*</body|\s*</html)',
                             raw_text, re.DOTALL | re.I)
        for qid, q_body in q_cards:
            text_m = re.search(r'<div[^>]+class=[\'"]q-text[\'"][^>]*>(.*?)</div>\s*<div[^>]+class=[\'"]options', q_body, re.DOTALL)
            raw_qs.append({'id': qid, 'question': text_m.group(1) if text_m else ""})

    template_coverage[cluster] += len(raw_qs)
    
    # Load compiled test
    rel_file = t['file']
    with gzip.open(f"public/{rel_file}", 'rt', encoding='utf-8') as f:
        comp_data = json.load(f)
    comp_qs = comp_data.get('questions', [])
    
    for idx in range(min(len(raw_qs), len(comp_qs))):
        rq = raw_qs[idx]
        cq = comp_qs[idx]
        
        raw_q_str = str(rq.get('question', '') or rq.get('q', ''))
        raw_en, raw_hi = extract_raw_spans(raw_q_str)
        
        comp_en = cq.get('question', {}).get('en')
        comp_hi = cq.get('question', {}).get('hi')
        
        # Check EN
        if comp_en and raw_en:
            r_en_v = norm_vis(raw_en)
            c_en_v = norm_vis(comp_en)
            if len(r_en_v) >= 15:
                total_en_checked += 1
                ratio_en = len(c_en_v) / len(r_en_v)
                if ratio_en < 0.95:
                    below_95_questions.append((ratio_en, 'EN', tid, idx+1, r_en_v, c_en_v))
                    
        # Check HI
        if comp_hi and raw_hi:
            r_hi_v = norm_vis(raw_hi)
            c_hi_v = norm_vis(comp_hi)
            if len(r_hi_v) >= 15:
                total_hi_checked += 1
                ratio_hi = len(c_hi_v) / len(r_hi_v)
                if ratio_hi < 0.95:
                    below_95_questions.append((ratio_hi, 'HI', tid, idx+1, r_hi_v, c_hi_v))

print("=== TEMPLATE COVERAGE OF COMPARED BODIES ===")
for cl, cnt in sorted(template_coverage.items()):
    print(f"  {cl}: {cnt:6d} question bodies covered")
print(f"Total question bodies covered: {sum(template_coverage.values())} across all 2,099 tests!")

print(f"\nTotal EN bodies checked: {total_en_checked}")
print(f"Total HI bodies checked: {total_hi_checked}")
print(f"Total questions below 95%: {len(below_95_questions)}")

below_95_questions.sort(key=lambda x: x[0])
print(f"\n=== QUESTIONS BELOW 95% (Listing all {len(below_95_questions)}) ===")
for r, lang, tid, qnum, rv, cv in below_95_questions[:30]:
    print(f"Ratio={r:.3f} [{lang}] | Test: {tid[:40]} Q{qnum}")
    print(f"  Raw visible : {repr(rv[:80])}")
    print(f"  Comp visible: {repr(cv[:80])}")
