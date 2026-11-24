import sqlite3
import json
import re

conn = sqlite3.connect('server/data/content.db')
cur = conn.cursor()

# 1. Add unplayable_reason column if not exists
cols = [c[1] for c in cur.execute("PRAGMA table_info(questions)").fetchall()]
if "unplayable_reason" not in cols:
    cur.execute("ALTER TABLE questions ADD COLUMN unplayable_reason TEXT")
    print("Added unplayable_reason column to questions table")
else:
    print("unplayable_reason column already exists")

DEAD_HOSTS = {'www.thepunditsofficial.in', 'thepunditstesting.hranker.com'}

def has_dead_host(text):
    if not text:
        return False
    return any(dh in text for dh in DEAD_HOSTS)

def has_visible_content(text):
    if not text:
        return False
    if '<img' in text.lower():
        return True
    cleaned = re.sub(r'<[^>]+>', '', text).replace('&nbsp;', ' ').strip()
    return len(cleaned) > 0

rows = cur.execute("""
    SELECT q.test_id, q.question_index, q.question_en, q.question_hi,
           q.options_json, q.correct_option_id, q.no_key, q.media_missing,
           t.template_cluster
    FROM questions q
    JOIN tests t ON q.test_id = t.id
""").fetchall()

print(f"Total questions loaded: {len(rows)}")

before_counts = {
    'media_missing_1': sum(1 for r in rows if r[7] == 1),
    'no_key_1': sum(1 for r in rows if r[6] == 1),
}
print("Before counts:", before_counts)

updates = []
reason_counts = {
    'dead_image': 0,
    'empty_option': 0,
    'no_key': 0,
    'empty_stem': 0,
    'bad_answer': 0,
    'other': 0,
    'playable': 0
}

for r in rows:
    test_id, q_idx, q_en, q_hi, opts_json, corr_id, no_key, med_miss, cluster = r
    
    stem = (q_en or '') + ' ' + (q_hi or '')
    opts = []
    try:
        opts = json.loads(opts_json or '[]')
    except:
        opts = []

    # Check dead host
    opts_str = json.dumps(opts)
    is_dead = has_dead_host(stem) or has_dead_host(opts_str)
    
    reason = None
    new_media_missing = 0

    if is_dead or (med_miss == 1 and cluster == 'T2'):
        reason = 'dead_image'
        new_media_missing = 1
        reason_counts['dead_image'] += 1
    else:
        # Check stem
        stem_ok = has_visible_content(q_en) or has_visible_content(q_hi)
        if not stem_ok:
            reason = 'empty_stem'
            reason_counts['empty_stem'] += 1
        else:
            # Check options
            valid_opts = [o for o in opts if has_visible_content(o.get('en') or o.get('text_en') or o.get('text') or o.get('hi') or '')]
            if len(valid_opts) < 2:
                reason = 'empty_option'
                reason_counts['empty_option'] += 1
            elif no_key == 1 or corr_id is None:
                reason = 'no_key'
                reason_counts['no_key'] += 1
            else:
                try:
                    c_id = int(corr_id)
                    if c_id < 0 or c_id >= len(opts):
                        reason = 'bad_answer'
                        reason_counts['bad_answer'] += 1
                    elif not has_visible_content(opts[c_id].get('en') or opts[c_id].get('text_en') or opts[c_id].get('text') or opts[c_id].get('hi') or ''):
                        reason = 'bad_answer'
                        reason_counts['bad_answer'] += 1
                    else:
                        reason = None
                        reason_counts['playable'] += 1
                except:
                    reason = 'bad_answer'
                    reason_counts['bad_answer'] += 1

    updates.append((new_media_missing, reason, test_id, q_idx))

cur.executemany("""
    UPDATE questions
    SET media_missing = ?, unplayable_reason = ?
    WHERE test_id = ? AND question_index = ?
""", updates)
conn.commit()

print("\nAfter counts per unplayable reason:")
for k, v in reason_counts.items():
    print(f"  {k}: {v}")

# Update test-level playable_questions
cur.execute("""
    UPDATE tests
    SET playable_questions = (
        SELECT COUNT(*)
        FROM questions q
        WHERE q.test_id = tests.id
          AND q.media_missing = 0
          AND q.unplayable_reason IS NULL
    )
""")

conn.commit()
conn.close()
print("\nSuccessfully updated questions.unplayable_reason and tests table metadata.")
