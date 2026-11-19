import sqlite3, re, json, html
from collections import defaultdict

DEAD_HOSTS = [
    'www.thepunditsofficial.in',
    'thepunditstesting.hranker.com',
    'englishmadhyam.info'
]

DEAD_REGEX = re.compile(r'https?://(?:' + '|'.join(re.escape(h) for h in DEAD_HOSTS) + r')[^\s"\'<>]+', re.I)

def get_visible_text(html_str):
    if not html_str:
        return ""
    text = html.unescape(str(html_str))
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text

conn = sqlite3.connect('server/data/content.db')
c = conn.cursor()

# Get all tests titles and total questions
c.execute("SELECT id, title, total_questions FROM tests")
test_meta = {r[0]: {"title": r[1], "total_q": r[2]} for r in c.fetchall()}

# Query questions
c.execute("""
    SELECT test_id, question_index, question_id_original, question_en, question_hi, options_json, solution_html
    FROM questions
""")

affected_questions = set() # (test_id, q_idx)
affected_tests = set()
dead_images_in_stem = [] # (test_id, q_idx, is_critical_stem, dead_urls, visible_text)
dead_images_in_options = [] # (test_id, q_idx, dead_urls)
dead_images_in_solution = [] # (test_id, q_idx, dead_urls)
test_dead_q_count = defaultdict(int)

examples_pool = []

for test_id, q_idx, q_orig_id, q_en, q_hi, opts_json, sol_html in c.fetchall():
    has_dead = False
    
    # Stem check
    stem_dead_urls = []
    for q_txt in (q_en, q_hi):
        if q_txt:
            found = DEAD_REGEX.findall(q_txt)
            if found:
                stem_dead_urls.extend(found)
                
    # Options check
    opt_dead_urls = []
    if opts_json:
        try:
            opts = json.loads(opts_json)
            for opt in opts:
                if isinstance(opt, dict):
                    for lang in ('en', 'hi'):
                        txt = opt.get(lang) or ""
                        found = DEAD_REGEX.findall(txt)
                        if found:
                            opt_dead_urls.extend(found)
                else:
                    found = DEAD_REGEX.findall(str(opt))
                    if found:
                        opt_dead_urls.extend(found)
        except Exception:
            pass
            
    # Solution check
    sol_dead_urls = []
    if sol_html:
        found = DEAD_REGEX.findall(sol_html)
        if found:
            sol_dead_urls.extend(found)
            
    if stem_dead_urls or opt_dead_urls or sol_dead_urls:
        has_dead = True
        affected_questions.add((test_id, q_idx))
        affected_tests.add(test_id)
        test_dead_q_count[test_id] += 1
        
        # Check if stem is broken: image in stem AND visible text < 15 chars
        vis_en = get_visible_text(q_en)
        vis_hi = get_visible_text(q_hi)
        max_vis = max(len(vis_en), len(vis_hi))
        is_stem_broken = bool(stem_dead_urls and max_vis < 15)
        
        if stem_dead_urls:
            dead_images_in_stem.append((test_id, q_idx, is_stem_broken, stem_dead_urls, vis_en or vis_hi))
        if opt_dead_urls:
            dead_images_in_options.append((test_id, q_idx, opt_dead_urls))
        if sol_dead_urls:
            dead_images_in_solution.append((test_id, q_idx, sol_dead_urls))
            
        if len(examples_pool) < 50:
            examples_pool.append({
                "test_id": test_id,
                "q_idx": q_idx,
                "title": test_meta.get(test_id, {}).get("title", ""),
                "is_stem_broken": is_stem_broken,
                "has_dead_options": bool(opt_dead_urls),
                "has_dead_solution": bool(sol_dead_urls),
                "dead_urls": (stem_dead_urls + opt_dead_urls + sol_dead_urls)[:3],
                "visible_stem": (vis_en or vis_hi)[:80]
            })

# Rank tests by % affected
ranked_tests = []
tests_above_30 = []
tests_above_60 = []

for tid, dead_cnt in test_dead_q_count.items():
    total = test_meta.get(tid, {}).get("total_q", 100)
    pct = (dead_cnt / total) * 100
    title = test_meta.get(tid, {}).get("title", "")
    entry = {"test_id": tid, "title": title, "dead_questions": dead_cnt, "total_questions": total, "pct": round(pct, 2)}
    ranked_tests.append(entry)
    if pct > 60:
        tests_above_60.append(entry)
    if pct > 30:
        tests_above_30.append(entry)

ranked_tests.sort(key=lambda x: x["pct"], reverse=True)

print("\n================ PER-HOST BREAKDOWN ================")
for h in DEAD_HOSTS:
    c.execute(f"SELECT COUNT(DISTINCT test_id), COUNT(*) FROM questions WHERE question_en LIKE '%{h}%' OR question_hi LIKE '%{h}%' OR options_json LIKE '%{h}%' OR solution_html LIKE '%{h}%'")
    tests_cnt, qs_cnt = c.fetchone()
    print(f"Host: {h} -> Affected Tests: {tests_cnt}, Affected Questions: {qs_cnt}")
print(f"Total affected tests     : {len(affected_tests):,}")
print(f"Total affected questions : {len(affected_questions):,}")
print(f"Questions with dead image in STEM : {len(dead_images_in_stem):,}")
stem_broken_cnt = sum(1 for x in dead_images_in_stem if x[2])
print(f"  -> Broken Stem (visible text < 15 chars) : {stem_broken_cnt:,}")
print(f"Questions with dead image in OPTIONS : {len(dead_images_in_options):,}")
print(f"Questions with dead image in SOLUTION: {len(dead_images_in_solution):,}")
print(f"Critical Broken Questions (Stem broken OR Options broken): {sum(1 for x in dead_images_in_stem if x[2]) + len(dead_images_in_options):,}")

print(f"\nTests ranked by % affected questions:")
print(f"  Tests with > 30% questions affected: {len(tests_above_30)}")
print(f"  Tests with > 60% questions affected: {len(tests_above_60)}")

print("\nTop 15 Most Affected Tests:")
for idx, t in enumerate(ranked_tests[:15], 1):
    print(f"  {idx}. {t['title']} ({t['test_id']}): {t['dead_questions']}/{t['total_questions']} ({t['pct']}%)")

print("\n20 Selected Examples:")
for idx, ex in enumerate(examples_pool[:20], 1):
    tag = "BROKEN_STEM" if ex['is_stem_broken'] else ("BROKEN_OPTS" if ex['has_dead_options'] else "SOLUTION_ONLY")
    print(f"{idx}. [{tag}] {ex['title']} - Q{ex['q_idx']}")
    print(f"   Stem: {ex['visible_stem']!r}")
    print(f"   Dead URL: {ex['dead_urls'][0]}")

# Save json report
report = {
    "total_affected_tests": len(affected_tests),
    "total_affected_questions": len(affected_questions),
    "stem_broken_count": stem_broken_cnt,
    "options_broken_count": len(dead_images_in_options),
    "solution_broken_count": len(dead_images_in_solution),
    "tests_above_30_pct": len(tests_above_30),
    "tests_above_60_pct": len(tests_above_60),
    "top_20_tests": ranked_tests[:20],
    "examples": examples_pool[:20]
}

with open("ingestion/reports/task_c_impact_report.json", "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
