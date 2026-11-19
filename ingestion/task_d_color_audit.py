import sqlite3, re, json, glob
from pathlib import Path

COLOR_WORD_RE = re.compile(r'\b(?:highlight(?:ed)?|bold|underlin(?:ed)?|italic|red|blue|green|colou?r(?:ed)?|shaded|circled)\b', re.I)
ATTR_COLOR_RE = re.compile(r'(?:color\s*:\s*|background(?:-color)?\s*:\s*|<font[^>]+color\s*=)', re.I)

# Query questions from content.db that mention color/format words
conn = sqlite3.connect('server/data/content.db')
c = conn.cursor()

c.execute("SELECT test_id, question_index, question_id_original, question_en, question_hi, solution_html FROM questions")
rows = c.fetchall()

total_matching_questions = 0
dropped_color_questions = []

# Map test_id to raw file
with open("audit_report.json", "r", encoding="utf-8") as f:
    audit = json.load(f)

test_id_to_file = {}
for entry in audit.get("files", []):
    folder = entry.get("folder", "")
    fn = entry.get("filename") or Path(entry["file"]).name
    tid = re.sub(r'[^a-zA-Z0-9_-]', '_', f"{folder}_{Path(fn).stem}").strip('_')
    test_id_to_file[tid] = entry["file"]

checked_tests = set()
raw_cache = {}

for test_id, q_idx, q_orig_id, q_en, q_hi, sol_html in rows:
    stem_txt = f"{q_en or ''} {q_hi or ''}"
    if not COLOR_WORD_RE.search(stem_txt):
        continue
        
    total_matching_questions += 1
    
    # Check if raw HTML had color attribute
    rel_file = test_id_to_file.get(test_id)
    if not rel_file:
        continue
        
    if rel_file not in raw_cache:
        raw_p = Path(rel_file)
        if raw_p.exists():
            raw_cache[rel_file] = raw_p.read_text(encoding='utf-8', errors='replace')
        else:
            raw_cache[rel_file] = ""
            
    raw_content = raw_cache[rel_file]
    if not raw_content:
        continue
        
    # Check if compiled question text retains color/font/style or if it was present in raw but dropped in compiled
    # In compiled question:
    compiled_has_color = bool(ATTR_COLOR_RE.search(stem_txt))
    
    # If compiled has NO color attribute, let's see if the raw question in raw_content had color
    if not compiled_has_color:
        # Search for snippet of question stem in raw content
        # Take first 30 chars of visible question
        clean_snip = re.sub(r'<[^>]+>', '', stem_txt).strip()[:35]
        if clean_snip and clean_snip in raw_content:
            pos = raw_content.find(clean_snip)
            raw_chunk = raw_content[max(0, pos-200):pos+400]
            if ATTR_COLOR_RE.search(raw_chunk):
                dropped_color_questions.append({
                    "test_id": test_id,
                    "q_idx": q_idx,
                    "compiled_stem": stem_txt[:120],
                    "raw_chunk": raw_chunk[:250]
                })

print(f"Total questions mentioning format/colour keywords: {total_matching_questions:,}")
print(f"Questions where raw HTML had colour/font attribute that was dropped: {len(dropped_color_questions):,}")

print("\n10 Raw vs Compiled Examples:")
for idx, ex in enumerate(dropped_color_questions[:10], 1):
    print(f"\n{idx}. Test: {ex['test_id']} - Q{ex['q_idx']}")
    print(f"   COMPILED: {ex['compiled_stem']}")
    print(f"   RAW SNIPPET: {ex['raw_chunk']}")

report = {
    "total_matching_questions": total_matching_questions,
    "dropped_color_questions_count": len(dropped_color_questions),
    "examples": dropped_color_questions[:10]
}

with open("ingestion/reports/task_d_color_audit_report.json", "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
