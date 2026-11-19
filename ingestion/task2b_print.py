import json, gzip, re
from pathlib import Path

# Load audit report to map test_id to raw file
with open('audit_report.json', 'r', encoding='utf-8') as f:
    audit_files = json.load(f)['files']

# Build lookup by base filename
file_lookup = {f.get('filename'): f.get('file') for f in audit_files}

fraction_re = re.compile(r'class=[\'"]inline-block[\'"]|<span[^>]*>[^<]*<span', re.I)

samples_opt = []
samples_sol = []

for p in Path('public/data/tests').glob('*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    cluster = data.get('template_cluster')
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
        
        # Check options
        raw_options = rq.get('options', [])
        comp_options = cq.get('options', [])
        for opt_idx in range(min(len(raw_options), len(comp_options))):
            ropt = raw_options[opt_idx]
            copt = comp_options[opt_idx]
            if fraction_re.search(str(ropt)):
                samples_opt.append((tid, idx+1, opt_idx+1, ropt, copt))
                
        # Check solutions
        rsol = rq.get('solution', '')
        csol = cq.get('solution', '')
        if fraction_re.search(str(rsol)) and len(samples_sol) < 3:
            samples_sol.append((tid, idx+1, rsol, csol))
            
    if len(samples_opt) >= 5 and len(samples_sol) >= 3:
        break

print(f"Matched {len(samples_opt)} options and {len(samples_sol)} solutions with raw HTML.")

print("\n=== 3 OPTIONS WITH NESTED SPANS ===")
for i, (tid, qnum, onum, ropt, copt) in enumerate(samples_opt[:3]):
    print(f"\n--- Option Sample {i+1} (Test {tid}, Q{qnum}, Option {onum}) ---")
    print("[RAW OPTION]")
    print(ropt)
    print("\n[COMPILED OPTION]")
    print(copt)

print("\n=== 1 SOLUTION WITH NESTED SPANS ===")
for i, (tid, qnum, rsol, csol) in enumerate(samples_sol[:1]):
    print(f"\n--- Solution Sample {i+1} (Test {tid}, Q{qnum}) ---")
    print("[RAW SOLUTION]")
    print(rsol[:400] + ("..." if len(rsol) > 400 else ""))
    print("\n[COMPILED SOLUTION]")
    print(csol[:400] + ("..." if len(csol) > 400 else ""))
