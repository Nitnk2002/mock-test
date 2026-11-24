import os
import sys
import glob
import json
import sqlite3
import hashlib
import re
from pathlib import Path
from collections import defaultdict, Counter

REPO_ROOT = Path(__file__).resolve().parent.parent
RBE_DIR = REPO_ROOT / "RBE MOCKS"
CONTENT_DB = REPO_ROOT / "server" / "data" / "content.db"

def main():
    print("=== STAGE 1: RBE DISCOVERY & AUDIT ===")
    
    # 1. File count, extensions, sizes
    files = list(RBE_DIR.glob("**/*"))
    files = [f for f in files if f.is_file()]
    print(f"Total files found: {len(files)}")
    
    exts = Counter(f.suffix.lower() for f in files)
    print(f"File extensions: {dict(exts)}")
    
    total_bytes = sum(f.stat().st_size for f in files)
    print(f"Total size: {total_bytes:,} bytes ({total_bytes / (1024*1024):.2f} MB)")
    
    # Content hashes
    file_hashes = {}
    hash_to_files = defaultdict(list)
    empty_files = []
    
    for f in sorted(files):
        data = f.read_bytes()
        sz = len(data)
        if sz == 0:
            empty_files.append(f)
        h = hashlib.sha256(data).hexdigest()
        file_hashes[f] = (h, sz)
        hash_to_files[h].append(f)
        
    print(f"Unique content hashes: {len(hash_to_files)}")
    print(f"Empty files (0 bytes): {len(empty_files)}")
    
    internal_dups = {h: flist for h, flist in hash_to_files.items() if len(flist) > 1}
    print(f"Internal duplicate groups in RBE: {len(internal_dups)}")
    for h, flist in internal_dups.items():
        print(f"  Group ({len(flist)} files, hash={h[:10]}):")
        for f in flist:
            print(f"    - {f.name} ({f.stat().st_size} bytes)")
            
    # 2. Check duplicates against content.db
    print("\n--- Checking duplicates against content.db ---")
    conn = sqlite3.connect(CONTENT_DB)
    cur = conn.cursor()
    
    db_tests = cur.execute("SELECT id, title, source_folder, total_questions FROM tests WHERE is_current = 1").fetchall()
    print(f"Active tests in content.db: {len(db_tests)}")
    
    # Let's inspect titles from content.db
    db_titles = {row[1].strip().lower(): row for row in db_tests}
    
    # Also fetch question hashes from content.db for comparison
    # We can sample or hash the first 3 questions of each test
    db_test_q_hashes = {}
    print("Loading question samples from content.db...")
    cur.execute("""
        SELECT test_id, question_index, question_en 
        FROM questions 
        WHERE is_current = 1 OR test_version = 1 
        ORDER BY test_id, question_index
    """)
    # To be fast and avoid loading all 95k questions into memory in an unindexed way:
    db_q_sample = defaultdict(list)
    for tid, qidx, qen in cur.fetchall():
        if len(db_q_sample[tid]) < 3 and qen:
            db_q_sample[tid].append(re.sub(r'\s+', ' ', qen).strip()[:100])
            
    conn.close()
    
    print(f"Indexed {len(db_q_sample)} existing tests from content.db for question signature matching")

if __name__ == "__main__":
    main()
