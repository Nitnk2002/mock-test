#!/usr/bin/env python3
"""
Task 0.5.1: Audit Data Quality
Analyzes public/data/index.json and sample tests to report:
- Total tests, total questions, keyed questions, unscored questions
- Distribution of categories, test_types, and sections_sources
- Distribution of subject_source ('original' vs 'tagger' vs 'unknown')
- Tests with partial keys, external images, MathJax
"""

import json
import gzip
from pathlib import Path
from collections import Counter

REPO_ROOT = Path(__file__).resolve().parent.parent
INDEX_FILE = REPO_ROOT / "public" / "data" / "index.json"
TESTS_DIR = REPO_ROOT / "public" / "data" / "tests"

def audit_data_quality():
    if not INDEX_FILE.exists():
        print(f"Error: {INDEX_FILE} not found.")
        return

    with open(INDEX_FILE, "r", encoding="utf-8") as f:
        tests = json.load(f)

    print("==================================================")
    print("           DATA QUALITY AUDIT REPORT              ")
    print("==================================================")
    print(f"Total Tests in index.json: {len(tests)}")
    
    total_q = sum(t.get("q_count", 0) for t in tests)
    keyed_q = sum(t.get("keyed_count", 0) for t in tests)
    unscored_q = sum(t.get("unscored_count", 0) for t in tests)
    print(f"Total Questions:          {total_q}")
    print(f"Keyed Questions:          {keyed_q}")
    print(f"Unscored Questions:       {unscored_q}")
    print(f"Tests with Partial Key:   {sum(1 for t in tests if t.get('has_partial_key'))}")
    print(f"Tests with External Img:  {sum(1 for t in tests if t.get('has_images'))}")
    print(f"Tests with MathJax:       {sum(1 for t in tests if t.get('has_mathjax'))}")

    print("\n--- Categories ---")
    for cat, cnt in Counter(t.get("category") for t in tests).most_common():
        print(f"  {cat}: {cnt}")

    print("\n--- Test Types ---")
    for tt, cnt in Counter(t.get("test_type") for t in tests).most_common():
        print(f"  {tt}: {cnt}")

    print("\n--- Sections Sources ---")
    for ss, cnt in Counter(t.get("sections_source") for t in tests).most_common():
        print(f"  {ss}: {cnt}")

    print("\n--- Marks Sources ---")
    for ms, cnt in Counter(t.get("marks_source") for t in tests).most_common():
        print(f"  {ms}: {cnt}")

    print("\n--- Duration Sources ---")
    for ds, cnt in Counter(t.get("duration_source") for t in tests).most_common():
        print(f"  {ds}: {cnt}")

    # Inspect subject_source across tests
    print("\nSampling subject sources across questions...")
    subject_sources = Counter()
    subject_names = Counter()
    sampled = 0
    for t in tests:
        rel_file = t.get("file")
        if not rel_file:
            continue
        test_path = REPO_ROOT / "public" / rel_file
        if not test_path.exists():
            continue
        sampled += 1
        try:
            with gzip.open(test_path, "rt", encoding="utf-8") as gz:
                test_data = json.load(gz)
                for q in test_data.get("questions", []):
                    ss = q.get("subject_source", "none")
                    subj = q.get("subject", "None")
                    subject_sources[ss] += 1
                    if subj:
                        subject_names[subj] += 1
        except Exception as e:
            pass
        if sampled % 500 == 0:
            print(f"  Scanned {sampled}/{len(tests)} tests...")

    print(f"\n--- Question Subject Sources (across all {sampled} tests) ---")
    for src, cnt in subject_sources.most_common():
        print(f"  {src}: {cnt}")

    print(f"\n--- Distinct Subject Labels in Questions ---")
    for subj, cnt in subject_names.most_common(15):
        print(f"  {subj}: {cnt}")
    print("==================================================")

if __name__ == "__main__":
    audit_data_quality()
