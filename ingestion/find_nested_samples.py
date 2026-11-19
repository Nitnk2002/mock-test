import json, gzip, glob, re
from pathlib import Path

# Search across test files for options and solutions containing nested spans or fractions
fraction_re = re.compile(r'class=[\'"]inline-block[\'"]|<span[^>]*>[^<]*<span', re.I)

found_opts = []
found_sols = []

# Let's inspect some compiled tests
for p in Path('public/data/tests').glob('*/*/*.json.gz'):
    with gzip.open(p, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    tid = data['id']
    for q in data.get('questions', []):
        # Check options
        for opt_idx, opt in enumerate(q.get('options', [])):
            en_opt = opt.get('en', '') or ''
            hi_opt = opt.get('hi', '') or ''
            combined = en_opt + ' ' + hi_opt
            if fraction_re.search(combined):
                found_opts.append((tid, q.get('id'), opt_idx, opt))
                if len(found_opts) >= 10:
                    break
        # Check solution
        sol = q.get('solution', '') or ''
        if fraction_re.search(sol):
            found_sols.append((tid, q.get('id'), sol))
            if len(found_sols) >= 5:
                break
    if len(found_opts) >= 10 and len(found_sols) >= 5:
        break

print(f"Found {len(found_opts)} options and {len(found_sols)} solutions with nested spans.")
