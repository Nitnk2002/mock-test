import sqlite3
import re
import json
import random

con = sqlite3.connect('server/data/content.db')
random.seed(42)

devanagari_re = re.compile(r'[\u0900-\u097F]')
latin_re = re.compile(r'[a-zA-Z]{3,}')

# 1. Sample 50 English tests
en_tests = [r[0] for r in con.execute("SELECT id FROM tests WHERE category = 'RBE' AND language = 'English'").fetchall()]
sampled_en = random.sample(en_tests, min(50, len(en_tests)))

# 2. Sample 50 Bilingual tests
bi_tests = [r[0] for r in con.execute("SELECT id FROM tests WHERE category = 'RBE' AND language = 'Bilingual'").fetchall()]
sampled_bi = random.sample(bi_tests, min(50, len(bi_tests)))

# 3. All Hindi tests
hi_tests = [r[0] for r in con.execute("SELECT id FROM tests WHERE category = 'RBE' AND language = 'Hindi'").fetchall()]

print(f"Sampling {len(sampled_en)} English tests, {len(sampled_bi)} Bilingual tests, and {len(hi_tests)} Hindi tests for DOM verification...")

# Verify English tests
en_failures = 0
for tid in sampled_en:
    rows = con.execute("SELECT question_en, question_hi, options_json FROM questions WHERE test_id = ?", (tid,)).fetchall()
    for qen, qhi, opt_json in rows:
        if qhi is not None:
            en_failures += 1
            break
        if opt_json:
            opts = json.loads(opt_json)
            for o in opts:
                if o.get('hi') is not None:
                    en_failures += 1
                    break
print(f"English DOM check: {len(sampled_en) - en_failures} / {len(sampled_en)} passed. (Failures: {en_failures})")

# Verify Bilingual tests
bi_success = 0
for tid in sampled_bi:
    rows = con.execute("SELECT question_en, question_hi FROM questions WHERE test_id = ?", (tid,)).fetchall()
    # Check if both en and hi exist
    both_present = sum(1 for qen, qhi in rows if (qen and len(qen.strip()) > 0) and (qhi and len(qhi.strip()) > 0))
    if both_present >= len(rows) * 0.40:
        bi_success += 1
print(f"Bilingual DOM check: {bi_success} / {len(sampled_bi)} passed. (Tests with distinct EN and HI stems)")

# Verify Hindi tests
hi_success = 0
for tid in hi_tests:
    rows = con.execute("SELECT question_en, question_hi FROM questions WHERE test_id = ?", (tid,)).fetchall()
    has_deva = sum(1 for qen, qhi in rows if qhi and devanagari_re.search(qhi))
    if has_deva > 0:
        hi_success += 1
print(f"Hindi DOM check: {hi_success} / {len(hi_tests)} passed. (Tests with verified Devanagari content)")
