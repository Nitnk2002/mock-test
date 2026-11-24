import os
import sys
import json
import sqlite3
import hashlib
import re
from pathlib import Path
from collections import defaultdict, Counter

REPO_ROOT = Path(__file__).resolve().parent.parent
RBE_DIR = REPO_ROOT / "RBE MOCKS"
CONTENT_DB = REPO_ROOT / "server" / "data" / "content.db"
OUTPUT_REPORT = REPO_ROOT / "ingestion" / "reports" / "rbe_audit_report.json"

DEVA_RE = re.compile(r'[\u0900-\u097F]')
URL_RE = re.compile(r'https?://[^\s"\'<>]+')
IMG_SRC_RE = re.compile(r'<img[^>]+src=["\']([^"\']+)["\']', re.I)

def clean_title(title):
    t = re.sub(r'^\d+[\s_-]+', '', title)
    t = re.sub(r'\.html$', '', t, flags=re.I)
    t = re.sub(r'[_\-]+', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()

def extract_quiz_data(content):
    pos = content.find('quizData')
    if pos == -1:
        return None, "No quizData variable"
    start_pos = content.find('{', pos)
    if start_pos == -1:
        return None, "No opening brace after quizData"
    
    decoder = json.JSONDecoder()
    raw_slice = content[start_pos:]
    try:
        obj, end_idx = decoder.raw_decode(raw_slice)
        return obj, None
    except Exception as e:
        # Try fixing unescaped backslashes in JS strings (e.g., \ , \ / in ASCII art or math)
        fixed_slice = re.sub(r'\\(?![/"\\bfnrtu])', r'\\\\', raw_slice)
        try:
            obj, end_idx = decoder.raw_decode(fixed_slice)
            return obj, None
        except Exception as e2:
            return None, f"JSON decode error: {e} (after fix: {e2})"

def main():
    print("=== STARTING COMPREHENSIVE RBE AUDIT ===")
    files = sorted(RBE_DIR.glob("*.html"))
    print(f"Total HTML files: {len(files)}")
    
    # Track file statistics
    total_size = sum(f.stat().st_size for f in files)
    file_hashes = {}
    content_hash_map = defaultdict(list)
    
    for f in files:
        b = f.read_bytes()
        h = hashlib.sha256(b).hexdigest()
        file_hashes[f.name] = h
        content_hash_map[h].append(f.name)
        
    print(f"Total size: {total_size:,} bytes ({total_size / (1024*1024):.2f} MB)")
    print(f"Unique content hashes: {len(content_hash_map)}")
    
    # Structure & Cluster analysis
    clusters = Counter()
    per_file_audit = []
    
    all_domains = Counter()
    image_reference_styles = Counter()
    
    malformed_files = []
    files_with_empty_options = []
    files_with_empty_stems = []
    files_with_invalid_answer = []
    
    total_questions = 0
    total_playable_questions = 0
    
    lang_counter = Counter()
    duration_counter = Counter()
    question_count_dist = Counter()
    marking_dist = Counter()
    
    for f in files:
        content = f.read_text(encoding='utf-8', errors='ignore')
        obj, err = extract_quiz_data(content)
        
        file_info = {
            "filename": f.name,
            "size": len(content),
            "sha256": file_hashes[f.name],
            "title": clean_title(f.name),
            "parse_error": err
        }
        
        if err:
            malformed_files.append((f.name, err))
            clusters["PARSE_ERROR"] += 1
            per_file_audit.append(file_info)
            continue
            
        time_minutes = obj.get("time_minutes")
        duration_counter[time_minutes] += 1
        
        qs = obj.get("questions", [])
        q_cnt = len(qs)
        total_questions += q_cnt
        question_count_dist[q_cnt] += 1
        
        # Check questions structure
        file_empty_opts = 0
        file_empty_stems = 0
        file_invalid_ans = 0
        file_playable = 0
        has_deva = False
        has_latin = False
        
        file_markings = set()
        
        for q in qs:
            q_stem = q.get("question", "")
            if DEVA_RE.search(q_stem): has_deva = True
            if re.search(r'[a-zA-Z]', q_stem): has_latin = True
            
            opts = [q.get(f"option{j}", "") for j in range(1, 5)]
            for opt in opts:
                if DEVA_RE.search(opt): has_deva = True
                if re.search(r'[a-zA-Z]', opt): has_latin = True
                # Check for URLs / images
                if opt and (opt.startswith("http://") or opt.startswith("https://")):
                    image_reference_styles["option_bare_url"] += 1
                    try:
                        domain = re.findall(r'https?://([^/]+)', opt)[0]
                        all_domains[domain] += 1
                    except: pass
                elif "<img" in opt.lower():
                    image_reference_styles["option_img_tag"] += 1
                    for src in IMG_SRC_RE.findall(opt):
                        try:
                            domain = re.findall(r'https?://([^/]+)', src)[0]
                            all_domains[domain] += 1
                        except: pass
            
            if "<img" in q_stem.lower():
                image_reference_styles["question_img_tag"] += 1
                for src in IMG_SRC_RE.findall(q_stem):
                    try:
                        domain = re.findall(r'https?://([^/]+)', src)[0]
                        all_domains[domain] += 1
                    except: pass
            elif q_stem.startswith("http://") or q_stem.startswith("https://"):
                image_reference_styles["question_bare_url"] += 1
                try:
                    domain = re.findall(r'https?://([^/]+)', q_stem)[0]
                    all_domains[domain] += 1
                except: pass
                
            sol = q.get("solution", "")
            if "<img" in sol.lower():
                image_reference_styles["solution_img_tag"] += 1
                for src in IMG_SRC_RE.findall(sol):
                    try:
                        domain = re.findall(r'https?://([^/]+)', src)[0]
                        all_domains[domain] += 1
                    except: pass
                    
            ans = q.get("answer")
            pos_m = q.get("positive_marking")
            neg_m = q.get("negative_marking")
            file_markings.add((pos_m, neg_m))
            
            # Validity checks
            is_stem_empty = not q_stem.strip()
            # An option is valid if it has non-empty text or starts with http or has <img>
            valid_opts = [o for o in opts if o.strip()]
            if is_stem_empty:
                file_empty_stems += 1
            if len(valid_opts) < 2:
                file_empty_opts += 1
            
            # Answer check
            # In RBE, answer is "1", "2", "3", "4" or 1, 2, 3, 4
            ans_idx = None
            try:
                ans_idx = int(ans)
            except:
                pass
            if ans_idx not in [1, 2, 3, 4]:
                file_invalid_ans += 1
            elif not opts[ans_idx - 1].strip():
                # Correct option itself is empty!
                file_invalid_ans += 1
                
            if not is_stem_empty and len(valid_opts) >= 2 and ans_idx in [1, 2, 3, 4] and opts[ans_idx-1].strip():
                file_playable += 1
                
        total_playable_questions += file_playable
        
        # Determine language
        file_lang = "unknown"
        if has_deva and has_latin:
            file_lang = "bilingual"
        elif has_deva:
            file_lang = "Hindi"
        elif has_latin:
            file_lang = "English"
        lang_counter[file_lang] += 1
        
        for m in file_markings:
            marking_dist[m] += 1
            
        file_info.update({
            "time_minutes": time_minutes,
            "total_questions": q_cnt,
            "playable_questions": file_playable,
            "empty_stems": file_empty_stems,
            "empty_options": file_empty_opts,
            "invalid_answer": file_invalid_ans,
            "language": file_lang,
            "markings": list(file_markings)
        })
        
        if file_empty_opts > 0:
            files_with_empty_options.append((f.name, file_empty_opts, q_cnt))
        if file_empty_stems > 0:
            files_with_empty_stems.append((f.name, file_empty_stems, q_cnt))
        if file_invalid_ans > 0:
            files_with_invalid_answer.append((f.name, file_invalid_ans, q_cnt))
            
        # Cluster classification
        # All valid RBE files use `quizData = { "time_minutes": ..., "questions": [ { sr_no, question, option1..4, answer, positive_marking, negative_marking, solution } ] }`
        cluster_name = "RBE_QUIZDATA_V1"
        if file_empty_opts > 0 or file_empty_stems > 0:
            cluster_name += "_DEFECTIVE"
        clusters[cluster_name] += 1
        per_file_audit.append(file_info)
        
    print("\n--- AUDIT SUMMARY ---")
    print(f"Total files audited: {len(files)}")
    print(f"Clusters: {dict(clusters)}")
    print(f"Malformed / Parse error files: {len(malformed_files)}")
    for mf in malformed_files:
        print(f"  {mf[0]}: {mf[1]}")
        
    print(f"\nFiles with empty options: {len(files_with_empty_options)}")
    if files_with_empty_options:
        for f_name, cnt, tot in files_with_empty_options[:10]:
            print(f"  {f_name}: {cnt}/{tot} empty options")
            
    print(f"\nFiles with empty question stems: {len(files_with_empty_stems)}")
    if files_with_empty_stems:
        for f_name, cnt, tot in files_with_empty_stems[:10]:
            print(f"  {f_name}: {cnt}/{tot} empty stems")

    print(f"\nFiles with invalid / missing answers: {len(files_with_invalid_answer)}")
    if files_with_invalid_answer:
        for f_name, cnt, tot in files_with_invalid_answer[:10]:
            print(f"  {f_name}: {cnt}/{tot} invalid answers")
            
    print(f"\nQuestion counts distribution: {dict(question_count_dist.most_common(10))}")
    print(f"Total questions: {total_questions}, Total playable: {total_playable_questions}")
    print(f"Languages: {dict(lang_counter)}")
    print(f"Durations (time_minutes): {dict(duration_counter.most_common(10))}")
    print(f"Markings (pos, neg): {dict(marking_dist.most_common(10))}")
    print(f"External domains: {dict(all_domains.most_common(10))}")
    print(f"Image reference styles: {dict(image_reference_styles)}")
    
    # Now check duplicates against content.db
    print("\n--- CHECKING DUPLICATES WITH content.db ---")
    conn = sqlite3.connect(CONTENT_DB)
    cur = conn.cursor()
    db_tests = cur.execute("SELECT id, title, source_folder, total_questions FROM tests WHERE is_current = 1").fetchall()
    
    db_title_map = {}
    for tid, ttitle, src, tq in db_tests:
        norm_t = clean_title(ttitle).lower()
        db_title_map[norm_t] = (tid, ttitle, src, tq)
        
    title_matches = []
    for f in per_file_audit:
        rbe_norm_t = clean_title(f["title"]).lower()
        if rbe_norm_t in db_title_map:
            db_match = db_title_map[rbe_norm_t]
            title_matches.append((f["filename"], f["title"], db_match))
            
    print(f"Exact/Normalized Title matches with content.db: {len(title_matches)}")
    for m in title_matches[:10]:
        print(f"  RBE '{m[0]}' ('{m[1]}') == DB '{m[2][1]}' (id={m[2][0]}, folder={m[2][2]}, Qs={m[2][3]})")
        
    # Check question hash overlap
    print("\nChecking question text overlap with content.db questions...")
    # Load sample question stems from content.db (first question of each test)
    cur.execute("""
        SELECT t.id, t.title, q.question_en 
        FROM tests t 
        JOIN questions q ON t.id = q.test_id AND t.version = q.test_version 
        WHERE t.is_current = 1 AND q.question_index = 1
    """)
    db_q1_map = {}
    for tid, ttitle, qen in cur.fetchall():
        if qen:
            clean_q = re.sub(r'<[^>]+>', ' ', qen)
            clean_q = re.sub(r'\s+', ' ', clean_q).strip().lower()
            if len(clean_q) > 20:
                h = hashlib.md5(clean_q.encode('utf-8')).hexdigest()
                db_q1_map[h] = (tid, ttitle, clean_q[:60])
                
    conn.close()
    
    print(f"Indexed Q1 from {len(db_q1_map)} content.db tests.")
    q1_matches = []
    for f in files:
        content = f.read_text(encoding='utf-8', errors='ignore')
        obj, err = extract_quiz_data(content)
        if not err and obj.get("questions"):
            # Check Q1 or first non-empty question
            for q_obj in obj["questions"][:3]:
                q_text = q_obj.get("question", "")
                clean_q = re.sub(r'<[^>]+>', ' ', q_text)
                clean_q = re.sub(r'\s+', ' ', clean_q).strip().lower()
                if len(clean_q) > 20:
                    h = hashlib.md5(clean_q.encode('utf-8')).hexdigest()
                    if h in db_q1_map:
                        q1_matches.append((f.name, db_q1_map[h]))
                        break
                    
    print(f"Question text matches with content.db: {len(q1_matches)}")
    for m in q1_matches[:10]:
        print(f"  RBE '{m[0]}' matches DB '{m[1][1]}' ({m[1][0]}): {m[1][2]}...")

    # Save complete audit report to JSON
    report_data = {
        "total_files": len(files),
        "total_size_bytes": total_size,
        "unique_content_hashes": len(content_hash_map),
        "clusters": dict(clusters),
        "malformed_files": malformed_files,
        "files_with_empty_options_count": len(files_with_empty_options),
        "files_with_empty_options": files_with_empty_options,
        "files_with_empty_stems_count": len(files_with_empty_stems),
        "files_with_empty_stems": files_with_empty_stems,
        "files_with_invalid_answer_count": len(files_with_invalid_answer),
        "files_with_invalid_answer": files_with_invalid_answer,
        "total_questions": total_questions,
        "total_playable_questions": total_playable_questions,
        "languages": dict(lang_counter),
        "durations": dict(duration_counter),
        "markings": {f"{k[0]}|{k[1]}": v for k, v in marking_dist.items()},
        "domains": dict(all_domains),
        "image_reference_styles": dict(image_reference_styles),
        "title_matches_with_db": [(m[0], m[1], m[2]) for m in title_matches],
        "q1_matches_with_db": [(m[0], m[1]) for m in q1_matches],
        "per_file": per_file_audit
    }
    
    OUTPUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT_REPORT, 'w', encoding='utf-8') as f_out:
        json.dump(report_data, f_out, indent=2)
        
    print(f"\nSaved full report to {OUTPUT_REPORT}")
    print("=== AUDIT COMPLETE ===")

if __name__ == "__main__":
    main()
