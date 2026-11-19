import gzip, json, glob, re, html
from pathlib import Path

# Load audit report to map test_id to raw file
with open('audit_report.json', 'r', encoding='utf-8') as f:
    audit_files = json.load(f)['files']
file_lookup = {f.get('filename'): f.get('file') for f in audit_files}

def norm_vis(text):
    if not text:
        return ""
    # strip tags
    t = re.sub(r'<[^>]+>', ' ', str(text))
    t = html.unescape(t)
    t = re.sub(r'\s+', ' ', t).strip()
    return t

below_100 = 0
below_98 = 0
below_95 = 0
total_checked = 0
all_ratios = []

for p in sorted(glob.glob('public/data/tests/*/*/*.json.gz')):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    cluster = data.get('template_cluster')
    tid = data.get('id')
    
    raw_rel = None
    for fn, rf in file_lookup.items():
        if fn and fn.replace('.html', '').replace(' ', '_').lower() in tid.lower():
            raw_rel = rf
            break
    if not raw_rel or not Path(raw_rel).exists():
        continue
        
    raw_text = Path(raw_rel).read_text(encoding='utf-8', errors='replace')
    
    # Extract raw questions based on cluster
    raw_qs = []
    if cluster in ('T1', 'T2'):
        m_qs = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if m_qs:
            try:
                raw_qs = json.loads(m_qs.group(1))
            except Exception:
                pass
    elif cluster == 'T4':
        m_qs = re.search(r'const testQuestions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if m_qs:
            try:
                raw_qs = json.loads(m_qs.group(1))
            except Exception:
                pass
    elif cluster == 'T5':
        m_qs = re.search(r'var questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if m_qs:
            try:
                raw_qs = json.loads(m_qs.group(1))
            except Exception:
                pass
                
    comp_qs = data.get('questions', [])
    for idx in range(min(len(raw_qs), len(comp_qs))):
        rq = raw_qs[idx]
        cq = comp_qs[idx]
        
        raw_q_str = str(rq.get('question', '') or rq.get('q', ''))
        raw_v = norm_vis(raw_q_str)
        if not raw_v or len(raw_v) < 10:
            continue
            
        c_en = norm_vis(cq.get('question', {}).get('en'))
        c_hi = norm_vis(cq.get('question', {}).get('hi'))
        
        is_bilingual = ('class="eqt"' in raw_q_str or 'class="hqt"' in raw_q_str or 
                        'class="lang-en"' in raw_q_str or 'class="lang-hi"' in raw_q_str)
        
        if is_bilingual:
            # Compiled text has separated en and hi; sum their visible lengths
            comp_v_len = len(c_en) + len(c_hi)
        else:
            comp_v_len = max(len(c_en), len(c_hi))
            
        ratio = comp_v_len / len(raw_v)
        total_checked += 1
        
        if ratio < 0.95:
            below_95 += 1
        if ratio < 0.98:
            below_98 += 1
        if ratio < 1.00:
            below_100 += 1
            all_ratios.append((ratio, tid, idx+1, raw_v, c_en, c_hi))

print(f"Total question bodies checked against raw: {total_checked}")
print(f"Count below 100%: {below_100} ({below_100/total_checked*100:.2f}%)")
print(f"Count below 98% : {below_98} ({below_98/total_checked*100:.2f}%)")
print(f"Count below 95% : {below_95} ({below_95/total_checked*100:.2f}%)")

all_ratios.sort(key=lambda x: x[0])
print("\n=== 10 Examples of Lowest Ratios ===")
for r, tid, qnum, rv, ce, ch in all_ratios[:10]:
    print(f"Ratio={r:.3f} | Test: {tid[:40]} Q{qnum}")
    print(f"  Raw visible : {repr(rv[:80])}")
    print(f"  Comp en/hi  : {repr(ce[:50])} / {repr(ch[:50])}")
