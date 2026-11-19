import glob, gzip, json, os, re, html
from pathlib import Path
from collections import defaultdict, Counter

TAG_RE = re.compile(r'<(?:[a-zA-Z][a-zA-Z0-9]*(?:\s+[^<>]*)?|/[a-zA-Z][a-zA-Z0-9]*\s*)>')
ON_RE = re.compile(r'\s+on[a-zA-Z]+\s*=', re.I)

def has_on_outside_tags(s):
    if not s:
        return False, None
    last = 0
    for m in TAG_RE.finditer(s):
        outside = s[last:m.start()]
        m_on = ON_RE.search(outside)
        if m_on:
            return True, outside[max(0, m_on.start()-10):m_on.end()+20]
        last = m.end()
    outside = s[last:]
    m_on = ON_RE.search(outside)
    if m_on:
        return True, outside[max(0, m_on.start()-10):m_on.end()+20]
    return False, None

def get_visible_text(html_str):
    if not html_str:
        return ""
    text = html.unescape(str(html_str))
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text

# Load audit report for cluster mapping
with open("audit_report.json", "r", encoding="utf-8") as f:
    audit = json.load(f)

id_to_cluster = {}
for entry in audit.get("files", []):
    folder = entry.get("folder", "")
    fn = entry.get("filename") or Path(entry["file"]).name
    tid = re.sub(r'[^a-zA-Z0-9_-]', '_', f"{folder}_{Path(fn).stem}").strip('_')
    id_to_cluster[tid] = entry.get("template_cluster", "T?")

old_files = {Path(f).stem.replace(".json", ""): f for f in glob.glob("../mock-test-backup/data/tests/**/*.json.gz", recursive=True)}
new_files = {Path(f).stem.replace(".json", ""): f for f in glob.glob("public/data/tests/**/*.json.gz", recursive=True)}

common_ids = sorted(list(set(old_files.keys()) & set(new_files.keys())))
print(f"Comparing {len(common_ids)} tests across old and new builds...")

changed_fields_by_template = defaultdict(int)
total_fields_by_template = defaultdict(int)
all_changes = []

raw_on_count = 0
raw_on_examples = []

for tid in common_ids:
    tpl = id_to_cluster.get(tid, "T?")
    with gzip.open(old_files[tid], "rt", encoding="utf-8") as f_old, gzip.open(new_files[tid], "rt", encoding="utf-8") as f_new:
        d_old = json.load(f_old)
        d_new = json.load(f_new)
        
    qs_old = d_old.get("questions", [])
    qs_new = d_new.get("questions", [])
    
    for i in range(min(len(qs_old), len(qs_new))):
        qo = qs_old[i]
        qn = qs_new[i]
        
        # Scan question raw text for \s+on[a-z]+\s*= outside tags
        q_raw_en = (qo.get("question") or {}).get("en") or ""
        q_raw_hi = (qo.get("question") or {}).get("hi") or ""
        has_on, snippet = has_on_outside_tags(q_raw_en)
        if not has_on:
            has_on, snippet = has_on_outside_tags(q_raw_hi)
        if has_on:
            raw_on_count += 1
            if len(raw_on_examples) < 15:
                raw_on_examples.append((tid, f"Q{i+1}", snippet))
        
        # Check question en/hi
        for lang in ("en", "hi"):
            total_fields_by_template[tpl] += 1
            vo = get_visible_text((qo.get("question") or {}).get(lang))
            vn = get_visible_text((qn.get("question") or {}).get(lang))
            if vo != vn:
                diff_len = abs(len(vn) - len(vo))
                changed_fields_by_template[tpl] += 1
                all_changes.append((diff_len, len(vo), len(vn), vo, vn, tpl, f"Q{i+1}.question.{lang}", tid))
                
        # Check options
        opts_o = qo.get("options", [])
        opts_n = qn.get("options", [])
        for j in range(min(len(opts_o), len(opts_n))):
            oo = opts_o[j]
            on = opts_n[j]
            if isinstance(oo, dict) and isinstance(on, dict):
                for lang in ("en", "hi"):
                    total_fields_by_template[tpl] += 1
                    vo = get_visible_text(oo.get(lang))
                    vn = get_visible_text(on.get(lang))
                    if vo != vn:
                        diff_len = abs(len(vn) - len(vo))
                        changed_fields_by_template[tpl] += 1
                        all_changes.append((diff_len, len(vo), len(vn), vo, vn, tpl, f"Q{i+1}.opt{j+1}.{lang}", tid))
            else:
                total_fields_by_template[tpl] += 1
                vo = get_visible_text(oo)
                vn = get_visible_text(on)
                if vo != vn:
                    diff_len = abs(len(vn) - len(vo))
                    changed_fields_by_template[tpl] += 1
                    all_changes.append((diff_len, len(vo), len(vn), vo, vn, tpl, f"Q{i+1}.opt{j+1}", tid))
                    
        # Check solution
        total_fields_by_template[tpl] += 1
        vo = get_visible_text(qo.get("solution"))
        vn = get_visible_text(qn.get("solution"))
        if vo != vn:
            diff_len = abs(len(vn) - len(vo))
            changed_fields_by_template[tpl] += 1
            all_changes.append((diff_len, len(vo), len(vn), vo, vn, tpl, f"Q{i+1}.solution", tid))

print("\n================ CHANGED FIELDS PER TEMPLATE ================")
for tpl in sorted(total_fields_by_template.keys()):
    chg = changed_fields_by_template[tpl]
    tot = total_fields_by_template[tpl]
    pct = (chg / tot * 100) if tot else 0
    print(f"Template {tpl}: {chg:,} changed / {tot:,} total fields ({pct:.2f}%)")

print(f"\nTotal changed fields across all templates: {len(all_changes):,}")

# Sort by diff_len
all_changes.sort(key=lambda x: x[0])

print("\n================ 10 SHORTEST DIFFS ================")
for idx, item in enumerate(all_changes[:10], 1):
    diff_len, l_old, l_new, vo, vn, tpl, desc, tid = item
    print(f"{idx}. [{tpl}] {tid} {desc} (diff_len={diff_len}, old={l_old}, new={l_new}):")
    print(f"   OLD: {vo[:110]!r}")
    print(f"   NEW: {vn[:110]!r}")

print("\n================ 10 LONGEST DIFFS ================")
for idx, item in enumerate(all_changes[-10:], 1):
    diff_len, l_old, l_new, vo, vn, tpl, desc, tid = item
    print(f"{idx}. [{tpl}] {tid} {desc} (diff_len={diff_len}, old={l_old}, new={l_new}):")
    print(f"   OLD: {vo[:110]!r}")
    print(f"   NEW: {vn[:110]!r}")

print("\n================ RAW ON* OUTSIDE TAGS ================")
print(f"Questions whose RAW text contains '\\s+on[a-z]+\\s*=' outside tags: {raw_on_count}")
print("Examples:")
for tid, qid, snip in raw_on_examples:
    print(f"  - {tid} {qid}: ...{snip}...")

# Save json report
report = {
    "total_tests": len(common_ids),
    "changed_fields_by_template": dict(changed_fields_by_template),
    "total_fields_by_template": dict(total_fields_by_template),
    "raw_on_outside_tags_count": raw_on_count,
    "raw_on_examples": raw_on_examples[:10]
}
with open("ingestion/reports/task_a_diff_report.json", "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
