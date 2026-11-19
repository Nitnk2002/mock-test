import gzip, json, glob, re, html
from pathlib import Path

# Load audit report to map test_id to raw file
with open('audit_report.json', 'r', encoding='utf-8') as f:
    audit_files = json.load(f)['files']
file_lookup = {f.get('filename'): f.get('file') for f in audit_files}

def strip_tags_text(h):
    if not h:
        return ""
    txt = re.sub(r'<[^>]+>', '', str(h))
    return re.sub(r'\s+', '', html.unescape(txt))

short_counts = {}
short_examples = []

# Spot check across templates
sample_tests = sorted(list(Path('public/data/tests').glob('*/*/*.json.gz')))
print(f"Checking {len(sample_tests)} tests for compressed visible text (<60%)...")

checked = 0
for p in sample_tests:
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    cluster = data.get('template_cluster', 'unknown')
    tid = data.get('id')
    
    # Try finding the raw file
    raw_rel = None
    for fn, rf in file_lookup.items():
        if fn and fn.replace('.html', '').replace(' ', '_').lower() in tid.lower():
            raw_rel = rf
            break
    if not raw_rel or not Path(raw_rel).exists():
        continue
        
    raw_text = Path(raw_rel).read_text(encoding='utf-8', errors='replace')
    
    if cluster == 'T2' or cluster == 'T1':
        m_qs = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
        if not m_qs:
            continue
        try:
            raw_qs = json.loads(m_qs.group(1))
        except Exception:
            continue
            
        comp_qs = data.get('questions', [])
        for idx in range(min(len(raw_qs), len(comp_qs))):
            rq = raw_qs[idx]
            cq = comp_qs[idx]
            
            raw_q_text = rq.get('question', '')
            raw_vis = strip_tags_text(raw_q_text)
            
            # compiled visible (either en or hi or combined)
            c_en = strip_tags_text(cq.get('question', {}).get('en'))
            c_hi = strip_tags_text(cq.get('question', {}).get('hi'))
            # Since raw might be bilingual, compare max of (en, hi) or total
            c_vis = c_en if len(c_en) > len(c_hi) else c_hi
            
            # If raw was bilingual with eqt/hqt, raw_vis has both languages concatenated.
            # In that case, each single language is ~50% of the concatenated raw text.
            is_bilingual = 'class="eqt"' in str(raw_q_text) or 'class="hqt"' in str(raw_q_text)
            comp_to_check = (c_en + c_hi) if is_bilingual else c_vis
            
            if len(raw_vis) > 20 and len(comp_to_check) < 0.6 * len(raw_vis):
                short_counts[cluster] = short_counts.get(cluster, 0) + 1
                if len(short_examples) < 10:
                    short_examples.append((tid, idx+1, len(raw_vis), len(comp_to_check), raw_q_text[:100], cq.get('question')))
    
    checked += 1
    if checked % 500 == 0:
        print(f"Checked {checked} tests...")

print(f"\nFinished checking {checked} tests.")
print("Short counts (<60%):", short_counts)
print(f"Total short: {sum(short_counts.values())}")
for ex in short_examples:
    print(ex)
