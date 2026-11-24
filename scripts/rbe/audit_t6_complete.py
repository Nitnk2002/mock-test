import os
import glob
import re
import json
import random
from html import unescape

rbe_dir = "RBE MOCKS"
files = sorted(glob.glob(f"{rbe_dir}/**/*.html", recursive=True) + glob.glob(f"{rbe_dir}/*.html"))
# Deduplicate file list if recursive matched duplicates
seen = set()
unique_files = []
for f in files:
    norm = os.path.normpath(f)
    if norm not in seen:
        seen.add(norm)
        unique_files.append(norm)

print(f"Total unique RBE HTML files: {len(unique_files)}")

# 1. Answer Key Range and Distribution
ans_counter = Counter = {}
non_standard_answers = [] # (file, q_idx, ans_val)
files_with_empty_shell = []
files_with_empty_options = []
defective_breakdown = {
    'empty_stem': [],
    'empty_option': [],
    'no_key': [],
    'out_of_range_key': []
}

# Image URL pattern
IMG_URL_RE = re.compile(r'https?://[^\s"\'<>]+\.(?:png|jpe?g|gif|webp|svg)', re.I)

def wrap_and_clean_option(opt_str):
    if not opt_str or not opt_str.strip():
        return ""
    s = opt_str.strip()
    # If it is a bare image URL, wrap it in <img>
    if IMG_URL_RE.match(s) and '<img' not in s:
        return f'<img src="{s}" alt="Option Image" />'
    return s

def has_visible_content(html_str):
    if not html_str:
        return False
    if '<img' in html_str.lower():
        return True
    text = re.sub(r'<[^>]+>', '', html_str).strip()
    return len(text) > 0

total_questions_all_files = 0
total_playable_questions = 0

for fpath in unique_files:
    fname = os.path.basename(fpath)
    if fname.startswith("683_SSC_Selection_Post_P-12_2024_Number_Series_"):
        files_with_empty_shell.append(fname)
        continue

    try:
        with open(fpath, 'r', encoding='utf-8', errors='ignore') as f:
            content = f.read()
    except Exception as e:
        continue

    # Extract JSON quizData
    m = re.search(r'(?:const|var|let)\s+quizData\s*=\s*(\{[\s\S]*?\n\s*\});', content)
    if not m:
        m = re.search(r'(?:const|var|let)\s+quizData\s*=\s*(\{[\s\S]*?\});', content)
    if not m:
        files_with_empty_shell.append(fname)
        continue

    raw_json_str = m.group(1).strip()
    # Pre-sanitize unescaped backslashes
    sanitized_json = re.sub(r'\\(?![/"\\bfnrtu])', r'\\\\', raw_json_str)
    try:
        parsed_data = json.loads(sanitized_json)
        q_list = parsed_data.get('questions') or []
    except Exception as e:
        continue

    if not q_list:
        files_with_empty_shell.append(fname)
        continue

    for q_idx, q in enumerate(q_list, 1):
        total_questions_all_files += 1
        
        # Stem check
        stem = q.get('question') or q.get('stem') or ''
        has_stem = has_visible_content(stem)
        if not has_stem:
            defective_breakdown['empty_stem'].append((fname, q_idx, stem))

        # Options check (with bare image wrapping rule)
        # Check option1..4 first, fallback to options list/dict
        opts = []
        if any(f'option{i}' in q for i in range(1, 5)):
            opts = [q.get(f'option{i}', '') for i in range(1, 5)]
        elif 'options' in q:
            opts = q.get('options') or []
            if isinstance(opts, dict):
                opts = [opts[k] for k in sorted(opts.keys())]
        
        cleaned_opts = [wrap_and_clean_option(str(o)) for o in opts]
        has_at_least_2_valid = sum(1 for o in cleaned_opts if has_visible_content(o)) >= 2
        if not has_at_least_2_valid:
            defective_breakdown['empty_option'].append((fname, q_idx, [str(o)[:50] for o in opts]))

        # Answer check
        ans = q.get('answer') or q.get('ans') or q.get('correct') or ''
        ans_str = str(ans).strip()
        ans_counter[ans_str] = ans_counter.get(ans_str, 0) + 1

        if not ans_str:
            defective_breakdown['no_key'].append((fname, q_idx))
        elif ans_str not in {'1', '2', '3', '4'}:
            defective_breakdown['out_of_range_key'].append((fname, q_idx, ans_str))
        else:
            if has_stem and has_at_least_2_valid:
                total_playable_questions += 1

print("\n--- RBE QUESTION & ANSWER KEY AUDIT RESULTS ---")
print(f"Total Questions scanned across RBE: {total_questions_all_files}")
print(f"Playable Questions (Valid stem, >= 2 valid options, answer in 1..4): {total_playable_questions}")
print(f"Empty Shell Files: {len(files_with_empty_shell)} ({files_with_empty_shell})")

print("\nAnswer Value Distribution across all RBE questions:")
for k, count in sorted(ans_counter.items(), key=lambda x: str(x[0])):
    print(f"  ans='{k}': {count} questions")

print("\nDefective Classification Breakdown:")
print(f"  Empty Stem:        {len(defective_breakdown['empty_stem'])}")
print(f"  Empty Option:      {len(defective_breakdown['empty_option'])}")
print(f"  No Key (blank):    {len(defective_breakdown['no_key'])}")
print(f"  Out of Range Key:  {len(defective_breakdown['out_of_range_key'])}")

print("\n3 Raw Examples for Empty Option (if any):")
for ex in defective_breakdown['empty_option'][:3]:
    print(f"  File: {ex[0]} | Q#{ex[1]} | Raw Options: {ex[2]}")

print("\n3 Raw Examples for Out of Range Key (if any):")
for ex in defective_breakdown['out_of_range_key'][:3]:
    print(f"  File: {ex[0]} | Q#{ex[1]} | Raw Ans Value: '{ex[2]}'")
