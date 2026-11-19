import glob, gzip, json, os, re, html
from pathlib import Path
from collections import defaultdict

def get_visible_text(html_str):
    if not html_str:
        return ""
    text = html.unescape(str(html_str))
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text

def normalize_entity_ws(s):
    if not s:
        return ""
    # unescape entities and normalize whitespace
    t = html.unescape(str(s))
    t = re.sub(r'\s+', ' ', t).strip()
    return t

with open("audit_report.json", "r", encoding="utf-8") as f:
    audit = json.load(f)

id_to_cluster = {}
for entry in audit.get("files", []):
    folder = entry.get("folder", "")
    fn = entry.get("filename") or Path(entry["file"]).name
    tid = re.sub(r'[^a-zA-Z0-9_-]', '_', f"{folder}_{Path(fn).stem}").strip('_')
    id_to_cluster[tid] = entry.get("template_cluster", "T?")

old_files = {Path(f).stem.replace(".json", ""): f for f in glob.glob("../mock-test-prev/public/data/tests/**/*.json.gz", recursive=True)}
new_files = {Path(f).stem.replace(".json", ""): f for f in glob.glob("public/data/tests/**/*.json.gz", recursive=True)}

common_ids = sorted(list(set(old_files.keys()) & set(new_files.keys())))
print(f"Comparing {len(common_ids)} tests between prev (4468250) and current...")

# Categories: identical, ws_entity_only, markup_only, visible_changed
cat_counts = defaultdict(lambda: defaultdict(int)) # tpl -> cat -> count
visible_diffs = [] # (len_diff, old_len, new_len, vo, vn, tpl, field_desc, tid)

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
        
        # Check question en/hi
        for lang in ("en", "hi"):
            so = (qo.get("question") or {}).get(lang) or ""
            sn = (qn.get("question") or {}).get(lang) or ""
            if so == sn:
                cat_counts[tpl]["identical"] += 1
            elif normalize_entity_ws(so) == normalize_entity_ws(sn):
                cat_counts[tpl]["ws_entity_only"] += 1
            else:
                vo = get_visible_text(so)
                vn = get_visible_text(sn)
                if vo == vn:
                    cat_counts[tpl]["markup_only"] += 1
                else:
                    cat_counts[tpl]["visible_changed"] += 1
                    diff_len = abs(len(vn) - len(vo))
                    visible_diffs.append((diff_len, len(vo), len(vn), vo, vn, tpl, f"Q{i+1}.question.{lang}", tid))
                    
        # Check options
        opts_o = qo.get("options", [])
        opts_n = qn.get("options", [])
        for j in range(min(len(opts_o), len(opts_n))):
            oo = opts_o[j]
            on = opts_n[j]
            if isinstance(oo, dict) and isinstance(on, dict):
                for lang in ("en", "hi"):
                    so = oo.get(lang) or ""
                    sn = on.get(lang) or ""
                    if so == sn:
                        cat_counts[tpl]["identical"] += 1
                    elif normalize_entity_ws(so) == normalize_entity_ws(sn):
                        cat_counts[tpl]["ws_entity_only"] += 1
                    else:
                        vo = get_visible_text(so)
                        vn = get_visible_text(sn)
                        if vo == vn:
                            cat_counts[tpl]["markup_only"] += 1
                        else:
                            cat_counts[tpl]["visible_changed"] += 1
                            diff_len = abs(len(vn) - len(vo))
                            visible_diffs.append((diff_len, len(vo), len(vn), vo, vn, tpl, f"Q{i+1}.opt{j+1}.{lang}", tid))
            else:
                so = str(oo or "")
                sn = str(on or "")
                if so == sn:
                    cat_counts[tpl]["identical"] += 1
                elif normalize_entity_ws(so) == normalize_entity_ws(sn):
                    cat_counts[tpl]["ws_entity_only"] += 1
                else:
                    vo = get_visible_text(so)
                    vn = get_visible_text(sn)
                    if vo == vn:
                        cat_counts[tpl]["markup_only"] += 1
                    else:
                        cat_counts[tpl]["visible_changed"] += 1
                        diff_len = abs(len(vn) - len(vo))
                        visible_diffs.append((diff_len, len(vo), len(vn), vo, vn, tpl, f"Q{i+1}.opt{j+1}", tid))
                        
        # Check solution
        so = qo.get("solution") or ""
        sn = qn.get("solution") or ""
        if so == sn:
            cat_counts[tpl]["identical"] += 1
        elif normalize_entity_ws(so) == normalize_entity_ws(sn):
            cat_counts[tpl]["ws_entity_only"] += 1
        else:
            vo = get_visible_text(so)
            vn = get_visible_text(sn)
            if vo == vn:
                cat_counts[tpl]["markup_only"] += 1
            else:
                cat_counts[tpl]["visible_changed"] += 1
                diff_len = abs(len(vn) - len(vo))
                visible_diffs.append((diff_len, len(vo), len(vn), vo, vn, tpl, f"Q{i+1}.solution", tid))

print("\n================ FIELD DIFF BREAKDOWN BY TEMPLATE ================")
print(f"{'Tpl':<5} | {'Identical':<12} | {'WS/Entity':<12} | {'Markup Only':<12} | {'Visible Chg':<12} | {'Total Fields':<12}")
print("-" * 75)

grand_totals = defaultdict(int)
for tpl in sorted(cat_counts.keys()):
    c = cat_counts[tpl]
    tot = c["identical"] + c["ws_entity_only"] + c["markup_only"] + c["visible_changed"]
    for k in ("identical", "ws_entity_only", "markup_only", "visible_changed"):
        grand_totals[k] += c[k]
    grand_totals["total"] += tot
    print(f"{tpl:<5} | {c['identical']:<12,d} | {c['ws_entity_only']:<12,d} | {c['markup_only']:<12,d} | {c['visible_changed']:<12,d} | {tot:<12,d}")

print("-" * 75)
print(f"{'TOTAL':<5} | {grand_totals['identical']:<12,d} | {grand_totals['ws_entity_only']:<12,d} | {grand_totals['markup_only']:<12,d} | {grand_totals['visible_changed']:<12,d} | {grand_totals['total']:<12,d}")

# 20 largest visible-text diffs
visible_diffs.sort(key=lambda x: x[0], reverse=True)

print("\n================ 20 LARGEST VISIBLE-TEXT DIFFS ================")
for idx, item in enumerate(visible_diffs[:20], 1):
    diff_len, l_old, l_new, vo, vn, tpl, desc, tid = item
    print(f"\n{idx}. [{tpl}] {tid} {desc} (diff_len={diff_len:,}, old={l_old:,}, new={l_new:,}):")
    print(f"   OLD: {vo[:120]!r}")
    print(f"   NEW: {vn[:120]!r}")

report = {
    "counts_by_template": {tpl: dict(cat_counts[tpl]) for tpl in cat_counts},
    "grand_totals": dict(grand_totals),
    "top_20_visible_diffs": visible_diffs[:20]
}
with open("ingestion/reports/diff_categories_report.json", "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
