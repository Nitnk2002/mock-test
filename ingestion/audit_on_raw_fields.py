import json, re, gzip, glob, os
from pathlib import Path
from collections import defaultdict

TAG_RE = re.compile(r'<(?:[a-zA-Z][a-zA-Z0-9]*(?:\s+[^<>]*)?|/[a-zA-Z][a-zA-Z0-9]*\s*)>')
ON_RE = re.compile(r'\s+on[a-zA-Z]+\s*=', re.IGNORECASE)

def find_on_outside_tags(text):
    if not text:
        return []
    last = 0
    matches = []
    for m in TAG_RE.finditer(text):
        outside = text[last:m.start()]
        for m_on in ON_RE.finditer(outside):
            matches.append((outside[max(0, m_on.start()-15):m_on.end()+25], m_on.group(0).strip()))
        last = m.end()
    outside = text[last:]
    for m_on in ON_RE.finditer(outside):
        matches.append((outside[max(0, m_on.start()-15):m_on.end()+25], m_on.group(0).strip()))
    return matches

# Load audit report to map active tests
with open("audit_report.json", "r", encoding="utf-8") as f:
    audit_data = json.load(f)

with open("excluded.csv", "r", encoding="utf-8") as f:
    excluded_files = set(line.split(",")[0].strip() for line in f if line.strip())

active_entries = [e for e in audit_data.get("files", []) if e["file"] not in excluded_files]
print(f"Scanning {len(active_entries)} active raw test files for 'on...= outside tags' with re.IGNORECASE...")

# Control check
control_found = False
total_raw_matches = [] # list of dicts: file, test_id, snippet, matched_str

for entry in active_entries:
    rel_p = entry["file"]
    p = Path(rel_p)
    if not p.exists():
        continue
    folder = entry.get("folder", "")
    fn = entry.get("filename") or p.name
    tid = re.sub(r'[^a-zA-Z0-9_-]', '_', f"{folder}_{Path(fn).stem}").strip('_')
    
    # Read raw content
    raw_text = p.read_text(encoding='utf-8', errors='replace')
    
    # Find all matches in raw text
    matches = find_on_outside_tags(raw_text)
    if "122_OLIVEBOARD CGL 2025 T-2 MOCK -12" in rel_p:
        control_found = bool(matches)
        
    for snip, m_str in matches:
        total_raw_matches.append({
            "file": rel_p,
            "test_id": tid,
            "snippet": snip.strip(),
            "matched_str": m_str
        })

print(f"\nCONTROL CHECK (OLIVEBOARD_122 Q55): {'PASSED (Flagged)' if control_found else 'FAILED'}")
print(f"Total raw text 'on...= outside tags' matches across active files: {len(total_raw_matches)}")

# Now verify survival in compiled output
compiled_files = {Path(f).stem.replace(".json", ""): f for f in glob.glob("public/data/tests/**/*.json.gz", recursive=True)}

survived_count = 0
dropped_count = 0
survival_results = []

for match in total_raw_matches:
    tid = match["test_id"]
    m_str = match["matched_str"]
    snip = match["snippet"]
    gz_p = compiled_files.get(tid)
    if not gz_p:
        dropped_count += 1
        survival_results.append((match, False, "Compiled file not found"))
        continue
    with gzip.open(gz_p, 'rt', encoding='utf-8') as gf:
        compiled_data = json.load(gf)
    compiled_str = json.dumps(compiled_data, ensure_ascii=False)
    
    # Check if matched_str and key parts of snippet exist in compiled output
    # Specifically, check if the word before '=' survived followed by '='
    if m_str in compiled_str or snip in compiled_str or re.search(re.escape(m_str.replace(" ", "")), compiled_str.replace(" ", "")):
        survived_count += 1
        survival_results.append((match, True, "Survived"))
    else:
        # Check if the surrounding words survived
        words = [w for w in re.split(r'[^a-zA-Z0-9]+', snip) if len(w) > 2]
        surviving_words = [w for w in words if w in compiled_str]
        if len(surviving_words) >= len(words) - 1:
            survived_count += 1
            survival_results.append((match, True, "Survived (Normalised)"))
        else:
            dropped_count += 1
            survival_results.append((match, False, "Dropped"))

print(f"\n--- SURVIVAL AUDIT RESULTS ---")
print(f"Survived in compiled output: {survived_count} / {len(total_raw_matches)} ({(survived_count/len(total_raw_matches)*100 if total_raw_matches else 0):.2f}%)")
print(f"Dropped in compiled output : {dropped_count}")

print("\nExamples of Matches and Verification:")
for match, survived, reason in survival_results[:15]:
    print(f"  [{'OK' if survived else 'FAIL'}] {match['test_id']}: {match['matched_str']!r} in {match['snippet']!r} -> {reason}")

report = {
    "control_passed": control_found,
    "total_raw_matches_count": len(total_raw_matches),
    "survived_count": survived_count,
    "dropped_count": dropped_count,
    "matches": total_raw_matches
}
with open("ingestion/reports/raw_on_outside_tags_report.json", "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
