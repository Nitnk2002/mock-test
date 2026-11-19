import json, re, gzip
from pathlib import Path

audit_file = Path('audit_report.json')
with open(audit_file, 'r', encoding='utf-8') as f:
    audit_data = json.load(f)

# Build map from curr_id -> raw file path
seen_hashes = {}
file_map = {}
for f in audit_data.get('files', []):
    path_str = f['file']
    md5 = f.get('md5', '')
    size = f.get('size_bytes', 0)
    c = f.get('template_cluster', 'T?')
    folder = f.get('folder', '')
    filename = f.get('filename', Path(path_str).name)
    curr_id = re.sub(r'[^a-zA-Z0-9_-]', '_', f'{folder}_{Path(filename).stem}').strip('_')
    
    if size == 0 or f.get('near_empty', False) or f.get('truncated', False) or c == 'T6':
        continue
    if md5 in seen_hashes:
        continue
    if (Path(path_str)).read_text(encoding='utf-8', errors='replace').find('this.qs = [];') != -1:
        continue
    if '365__the_solvers_ProMocks Analogy - Eduquity Quiz 6_78669.html' in path_str:
        continue
    seen_hashes[md5] = curr_id
    file_map[curr_id] = (path_str, c)

index = json.load(open('public/data/index.json', 'r', encoding='utf-8'))
print(f'Active tests in index: {len(index)}, files in map: {len(file_map)}')

stats = {
    'T1': {'strict': 0, 'fallback': 0, 'failed': 0, 'mismatches': 0, 'total': 0},
    'T2': {'strict': 0, 'fallback': 0, 'failed': 0, 'mismatches': 0, 'total': 0},
    'T3': {'strict': 0, 'fallback': 0, 'failed': 0, 'mismatches': 0, 'total': 0},
    'T4': {'strict': 0, 'fallback': 0, 'failed': 0, 'mismatches': 0, 'total': 0},
    'T5': {'strict': 0, 'fallback': 0, 'failed': 0, 'mismatches': 0, 'total': 0},
}

for t in index:
    tid = t['id']
    path_str, cluster = file_map[tid]
    stats[cluster]['total'] += 1
    
    gz_path = Path('public') / t['file']
    with gzip.open(gz_path, 'rt', encoding='utf-8') as gz:
        compiled = json.load(gz)
    compiled_q_count = len(compiled['questions'])
    
    raw_html = Path(path_str).read_text(encoding='utf-8', errors='replace')
    
    if cluster == 'T1':
        m = re.search(r'this\.qs\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_html, re.DOTALL)
        if m:
            try:
                arr = json.loads(m.group(1))
                stats['T1']['strict'] += 1
                if len(arr) != compiled_q_count:
                    stats['T1']['mismatches'] += 1
            except Exception:
                stats['T1']['fallback'] += 1
        else:
            stats['T1']['failed'] += 1
            
    elif cluster == 'T2':
        m = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_html, re.DOTALL)
        if m:
            try:
                arr = json.loads(m.group(1))
                stats['T2']['strict'] += 1
                if len(arr) != compiled_q_count:
                    stats['T2']['mismatches'] += 1
            except Exception:
                stats['T2']['fallback'] += 1
        else:
            stats['T2']['failed'] += 1

    elif cluster == 'T3':
        cards = re.findall(r'<div[^>]+class=[\'"][^\'"]*q-card[^\'"]*[\'"][^>]+id=[\'"]q([a-f0-9]+)[\'"]', raw_html, re.I)
        stats['T3']['strict'] += 1
        if len(cards) != compiled_q_count:
            stats['T3']['mismatches'] += 1

    elif cluster == 'T4':
        m = re.search(r'const\s+qs\s*=\s*(\[\s*\{.*?\}\s*\])\s*(?:;\s*ans\s*=|,|;)', raw_html, re.DOTALL)
        if m:
            try:
                arr = json.loads(m.group(1))
                stats['T4']['strict'] += 1
                if len(arr) != compiled_q_count:
                    stats['T4']['mismatches'] += 1
            except Exception:
                stats['T4']['fallback'] += 1
        else:
            stats['T4']['failed'] += 1

    elif cluster == 'T5':
        m = re.search(r'this\.qs\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_html, re.DOTALL)
        if m:
            try:
                arr = json.loads(m.group(1))
                stats['T5']['strict'] += 1
                if len(arr) != compiled_q_count:
                    stats['T5']['mismatches'] += 1
            except Exception:
                stats['T5']['fallback'] += 1
        else:
            stats['T5']['failed'] += 1

print('Independent Parse Counts per Template:')
for c, st in stats.items():
    print(f'  {c}: Total={st["total"]}, Strict json.loads/HTML={st["strict"]}, Fallback={st["fallback"]}, Failed={st["failed"]}, Mismatches={st["mismatches"]}')
