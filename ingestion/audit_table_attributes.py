import json, re, glob, gzip
from pathlib import Path
from collections import defaultdict

with open("audit_report.json", "r", encoding="utf-8") as f:
    audit = json.load(f)

# Count colspan and rowspan in compiled content.db
import sqlite3
conn = sqlite3.connect("server/data/content.db")
c = conn.cursor()

c.execute("SELECT test_id, question_index, question_en, question_hi, options_json, solution_html FROM questions")
rows = c.fetchall()

colspan_qs = []
rowspan_qs = []

for tid, qidx, qen, qhi, opts, sol in rows:
    all_text = f"{qen or ''} {qhi or ''} {opts or ''} {sol or ''}"
    if 'colspan' in all_text.lower():
        colspan_qs.append((tid, qidx))
    if 'rowspan' in all_text.lower():
        rowspan_qs.append((tid, qidx))

print(f"Compiled questions with colspan: {len(colspan_qs)}")
print(f"Compiled questions with rowspan: {len(rowspan_qs)}")

# Now define and audit dropped colour:
# Default colors to ignore (standard text/neutral backgrounds):
DEFAULT_COLORS = {
    '#000', '#000000', 'black', '#111', '#111111', '#222', '#222222', '#333', '#333333',
    '#444', '#444444', '#555', '#555555', '#666', '#666666', '#888', '#888888', '#999',
    '#fff', '#ffffff', 'white', 'transparent', 'inherit', 'initial', 'none', 'currentColor'
}

COLOR_PAT = re.compile(r'(?:color\s*:\s*([^;"]+)|background(?:-color)?\s*:\s*([^;"]+)|<font[^>]+color=["\']?([^"\'>\s]+))', re.IGNORECASE)

def extract_non_default_colors(html_str):
    if not html_str:
        return []
    non_default = []
    for m in COLOR_PAT.finditer(html_str):
        val = (m.group(1) or m.group(2) or m.group(3) or "").strip().lower()
        # Clean quotes
        val = val.strip("'\"")
        # Check rgb(0,0,0) or rgb(255,255,255)
        if val in DEFAULT_COLORS or val.startswith("var(--"):
            continue
        if val in ('rgb(0, 0, 0)', 'rgb(0,0,0)', 'rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)', 'rgb(255,255,255)'):
            continue
        non_default.append(val)
    return non_default

# Map test_id to raw file
test_id_to_file = {}
for entry in audit.get("files", []):
    folder = entry.get("folder", "")
    fn = entry.get("filename") or Path(entry["file"]).name
    tid = re.sub(r'[^a-zA-Z0-9_-]', '_', f"{folder}_{Path(fn).stem}").strip('_')
    test_id_to_file[tid] = entry["file"]

non_default_dropped = []
raw_cache = {}

for tid, qidx, qen, qhi, opts, sol in rows:
    compiled_txt = f"{qen or ''} {qhi or ''} {opts or ''} {sol or ''}"
    rel_p = test_id_to_file.get(tid)
    if not rel_p or rel_p not in test_id_to_file.values():
        continue
    if rel_p not in raw_cache:
        p = Path(rel_p)
        raw_cache[rel_p] = p.read_text(encoding='utf-8', errors='replace') if p.exists() else ""
    raw_text = raw_cache[rel_p]
    if not raw_text:
        continue
        
    # Check if raw text had non-default colors near this question
    clean_snip = re.sub(r'<[^>]+>', '', (qen or qhi or ""))[:35].strip()
    if clean_snip and clean_snip in raw_text:
        pos = raw_text.find(clean_snip)
        raw_chunk = raw_text[max(0, pos-200):pos+600]
        raw_colors = extract_non_default_colors(raw_chunk)
        if raw_colors:
            compiled_colors = extract_non_default_colors(compiled_txt)
            missing = [c for c in raw_colors if c not in compiled_colors]
            if missing:
                non_default_dropped.append((tid, qidx, missing, clean_snip, raw_chunk[:150]))

print(f"\nNon-default dropped colours audit:")
print(f"Questions with non-default colors in raw chunk: {len(non_default_dropped)}")
print(f"Sample of dropped non-default colors:")
for ex in non_default_dropped[:10]:
    print(f"  - {ex[0]} Q{ex[1]}: missing colors={ex[2]} stem={ex[3]!r}")
