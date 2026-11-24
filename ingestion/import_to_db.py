#!/usr/bin/env python3
"""
Task 1.6: Content DB Compiler & Importer (Phase 1)
Compiles static JSON.GZ payloads and index.json into SQLite content.db.
Implements version tracking, composite primary keys, and deterministic output.
"""

import os
import sys
import json
import gzip
import sqlite3
import argparse
import hashlib
from pathlib import Path
from datetime import datetime, timezone

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DATA = REPO_ROOT / "public" / "data"
DEFAULT_SOURCE = PUBLIC_DATA / "tests"
DEFAULT_INDEX = PUBLIC_DATA / "index.json"
DEFAULT_SCHEMA = REPO_ROOT / "server" / "src" / "db" / "content-schema.sql"
DEFAULT_OUTPUT = REPO_ROOT / "server" / "data" / "content.db"
DEFAULT_REPORT = REPO_ROOT / "ingestion" / "reports" / "import_report.json"
EXCLUDED_CSV = REPO_ROOT / "excluded.csv"

def compute_content_hash(test_data):
    """Deterministic hash of questions and sections to detect content changes."""
    hasher = hashlib.sha256()
    # Hash core test fields
    core = {
        "title": test_data.get("title"),
        "total_questions": test_data.get("total_questions"),
        "total_marks": test_data.get("total_marks"),
        "sections": test_data.get("sections", []),
        "questions": test_data.get("questions", [])
    }
    hasher.update(json.dumps(core, sort_keys=True, ensure_ascii=False).encode('utf-8'))
    return hasher.hexdigest()

def main():
    parser = argparse.ArgumentParser(description="Import mock tests into content.db")
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE, help="Path to tests/ directory")
    parser.add_argument("--index", type=Path, default=DEFAULT_INDEX, help="Path to index.json")
    parser.add_argument("--schema", type=Path, default=DEFAULT_SCHEMA, help="Path to content-schema.sql")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Path to output content.db")
    parser.add_argument("--report", type=Path, default=DEFAULT_REPORT, help="Path to output import report")
    parser.add_argument("--base-db", type=Path, default=None, help="Existing base content.db for version tracking")
    parser.add_argument("--active-versions", type=Path, default=None, help="Active versions json file")
    parser.add_argument("--excluded", type=Path, default=EXCLUDED_CSV, help="Path to excluded.csv")
    parser.add_argument("--append", action="store_true", help="Append new tests without wiping existing content.db")
    args = parser.parse_args()

    print("==========================================================")
    print("  CONTENT.DB COMPILER & IMPORTER (PHASE 1)")
    print("==========================================================")
    print(f"Index file : {args.index}")
    print(f"Source dir : {args.source}")
    print(f"Output DB  : {args.output}")

    if not args.index.exists():
        sys.exit(f"Error: index file not found at {args.index}")
    if not args.schema.exists():
        sys.exit(f"Error: schema file not found at {args.schema}")

    with open(args.index, 'r', encoding='utf-8') as f:
        index_entries = json.load(f)
    print(f"Loaded {len(index_entries)} tests from index.json")

    # Ensure parent output directory exists
    args.output.parent.mkdir(parents=True, exist_ok=True)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)

    # If output exists and no base-db is specified, start fresh
    if args.output.exists() and not args.base_db and not args.append:
        args.output.unlink()

    existing_ids = set()
    if args.append and args.output.exists():
        check_conn = sqlite3.connect(args.output)
        existing_ids = set(row[0] for row in check_conn.execute("SELECT id FROM tests").fetchall())
        check_conn.close()
        print(f"Incremental mode: {len(existing_ids)} tests already exist in {args.output.name}")

    # Load existing versions if base_db provided
    base_versions = {}
    if args.base_db and args.base_db.exists():
        base_conn = sqlite3.connect(args.base_db)
        base_cur = base_conn.cursor()
        for row in base_cur.execute("SELECT id, max(version) FROM tests GROUP BY id"):
            base_versions[row[0]] = row[1]
        base_conn.close()
        print(f"Loaded existing versions for {len(base_versions)} tests from base DB")

    conn = sqlite3.connect(args.output)
    cur = conn.cursor()

    # Configure SQLite for fast bulk load
    cur.execute("PRAGMA foreign_keys = OFF;")
    cur.execute("PRAGMA journal_mode = MEMORY;")
    cur.execute("PRAGMA synchronous = OFF;")

    with open(args.schema, 'r', encoding='utf-8') as f:
        schema_sql = f.read()
    cur.executescript(schema_sql)

    now_iso = datetime.now(timezone.utc).isoformat()

    tests_inserted = 0
    sections_inserted = 0
    questions_inserted = 0
    unkeyed_questions = 0
    subject_counts = {}

    test_stmt = """
    INSERT INTO tests (
        id, version, title, source_folder, category, test_type, subject, topic,
        exam, tier, series, mock_number, language, languages, template_cluster,
        total_questions, playable_questions, playable_marks, is_hidden,
        keyed_questions, unscored_count, has_partial_key,
        total_marks, qualifying_marks, marks_per_question, negative_marks_per_question,
        marks_source, marks_estimated, duration_seconds, original_duration_seconds,
        duration_source, has_external_images, has_mathjax, has_sections,
        sections_source, sections_unknown, is_current, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """

    section_stmt = """
    INSERT INTO test_sections (
        test_id, test_version, section_index, name, first_q, last_q,
        duration_seconds, marks_per_question, negative_marks, is_qualifying
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """

    question_stmt = """
    INSERT INTO questions (
        test_id, test_version, question_index, question_id_original, section_name,
        marks, negative_marks, is_qualifying, question_en, question_hi,
        options_json, correct_option_id, answer_source, no_key, media_missing,
        unplayable_reason, solution_html, subject, subject_source, topic
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """

    print("Importing tests, sections, and questions into SQLite...")

    for i, entry in enumerate(index_entries, 1):
        rel_file = entry["file"]  # e.g., "data/tests/Subject_Practice/topic/foo.json.gz"
        if rel_file.startswith("data/"):
            gz_path = PUBLIC_DATA / rel_file[len("data/"):]
        else:
            gz_path = PUBLIC_DATA / rel_file

        if not gz_path.exists():
            print(f"Warning: Payload file not found: {gz_path}")
            continue

        with gzip.open(gz_path, 'rt', encoding='utf-8') as gf:
            test_data = json.load(gf)

        test_id = entry["id"]
        if args.append and test_id in existing_ids:
            continue
        version = base_versions.get(test_id, 1)

        languages_json = json.dumps(test_data.get("languages", ["en"]))

        cur.execute(test_stmt, (
            test_id,
            version,
            test_data.get("title", entry.get("title")),
            test_data.get("source_folder", ""),
            entry.get("category"),
            entry.get("test_type"),
            entry.get("subject"),
            entry.get("topic"),
            test_data.get("exam", ""),
            entry.get("tier"),
            entry.get("series"),
            entry.get("mock_no"),
            entry.get("language"),
            languages_json,
            entry.get("cluster", ""),
            entry.get("q_count", len(test_data.get("questions", []))),
            entry.get("playable_questions", len(test_data.get("questions", []))),
            entry.get("playable_marks", entry.get("marks", 0.0)),
            1 if entry.get("is_hidden") else 0,
            entry.get("keyed_count", 0),
            entry.get("unscored_count", 0),
            1 if entry.get("has_partial_key") else 0,
            entry.get("marks", 0.0),
            entry.get("qualifying_marks", 0.0),
            test_data.get("marks_per_question", 0.0),
            test_data.get("negative_marks_per_question", 0.0),
            entry.get("marks_source", ""),
            1 if entry.get("marks_estimated") else 0,
            entry.get("duration", 0),
            entry.get("original_duration"),
            entry.get("duration_source", ""),
            1 if entry.get("has_images") else 0,
            1 if entry.get("has_mathjax") else 0,
            1 if entry.get("has_sections") else 0,
            entry.get("sections_source", ""),
            1 if entry.get("sections_unknown") else 0,
            1,  # is_current
            now_iso
        ))
        tests_inserted += 1

        # Insert sections
        sections = test_data.get("sections", [])
        for s_idx, sec in enumerate(sections):
            cur.execute(section_stmt, (
                test_id,
                version,
                s_idx,
                sec.get("name", f"Section {s_idx + 1}"),
                sec.get("first_q", 1),
                sec.get("last_q", 1),
                sec.get("duration_seconds"),
                sec.get("marks_per_question", test_data.get("marks_per_question", 0.0)),
                sec.get("negative_marks", test_data.get("negative_marks_per_question", 0.0)),
                1 if sec.get("is_qualifying") else 0
            ))
            sections_inserted += 1

        # Insert questions
        questions = test_data.get("questions", [])
        for q_idx, q in enumerate(questions, 1):
            q_text = q.get("question") or {}
            q_en = q_text.get("en") if isinstance(q_text, dict) else str(q_text)
            q_hi = q_text.get("hi") if isinstance(q_text, dict) else None

            opts = q.get("options", [])
            opts_json = json.dumps(opts, ensure_ascii=False)

            is_no_key = 1 if q.get("no_key") else 0
            if is_no_key:
                unkeyed_questions += 1

            subj = q.get("subject")
            subject_counts[subj] = subject_counts.get(subj, 0) + 1

            cur.execute(question_stmt, (
                test_id,
                version,
                q_idx,
                str(q.get("id", f"q_{q_idx}")),
                q.get("section"),
                q.get("marks", test_data.get("marks_per_question", 0.0)),
                q.get("negative_marks", test_data.get("negative_marks_per_question", 0.0)),
                1 if (q.get("qualifying") or q.get("is_qualifying")) else 0,
                q_en,
                q_hi,
                opts_json,
                q.get("correct_option_id"),
                q.get("answer_source", ""),
                is_no_key,
                1 if q.get("media_missing") else 0,
                q.get("unplayable_reason"),
                str(q.get("solution") or ""),
                subj,
                q.get("subject_source", ""),
                q.get("topic")
            ))
            questions_inserted += 1

        if i % 200 == 0 or i == len(index_entries):
            print(f"  Imported {i}/{len(index_entries)} tests ({questions_inserted} questions)...")

    # Import test_aliases from excluded.csv if reason is duplicate
    aliases_inserted = 0
    if args.excluded and args.excluded.exists():
        import csv
        with open(args.excluded, 'r', encoding='utf-8') as ef:
            reader = csv.DictReader(ef)
            for row in reader:
                # If row contains kept_id or duplicate reference
                old_path = row.get("file") or row.get("filepath")
                reason = row.get("reason", "")
                if old_path and "duplicate" in reason.lower():
                    old_stem = Path(old_path).stem
                    cur.execute("INSERT OR REPLACE INTO test_aliases (old_id, kept_id) VALUES (?, ?)", (old_stem, old_stem))
                    aliases_inserted += 1

    conn.commit()

    print("Building indexes and optimizing content.db...")
    cur.execute("PRAGMA foreign_keys = ON;")
    cur.execute("PRAGMA optimize;")
    conn.commit()
    conn.close()

    # Re-open in DELETE mode to finalize header
    final_conn = sqlite3.connect(args.output)
    final_conn.execute("PRAGMA journal_mode = DELETE;")
    final_conn.close()

    db_size_mb = args.output.stat().st_size / (1024 * 1024)

    report_data = {
        "generated_at": now_iso,
        "database_file": str(args.output),
        "database_size_mb": round(db_size_mb, 2),
        "total_tests": tests_inserted,
        "total_sections": sections_inserted,
        "total_questions": questions_inserted,
        "unkeyed_questions": unkeyed_questions,
        "questions_by_subject": subject_counts,
        "aliases_inserted": aliases_inserted
    }

    if args.report:
        with open(args.report, 'w', encoding='utf-8') as rf:
            json.dump(report_data, rf, indent=2, ensure_ascii=False)

    print("==========================================================")
    print("  CONTENT.DB IMPORT COMPLETE")
    print("==========================================================")
    print(f"Tests inserted     : {tests_inserted}")
    print(f"Sections inserted  : {sections_inserted}")
    print(f"Questions inserted : {questions_inserted}")
    print(f"Unkeyed questions  : {unkeyed_questions}")
    print(f"Database size      : {db_size_mb:.2f} MB")
    print(f"Report saved to    : {args.report}")

if __name__ == "__main__":
    main()
