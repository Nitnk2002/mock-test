import re
from pathlib import Path

build_path = Path("ingestion/build.py")
content = build_path.read_text(encoding='utf-8')

# 1. PARSE_FAILURES_CSV path
content = content.replace(
    'PARSE_FAILURES_CSV = REPO_ROOT / "parse_failures.csv"',
    'PARSE_FAILURES_CSV = REPO_ROOT / "ingestion" / "reports" / "parse_failures.csv"'
)

# 2. clean_title
lines = content.splitlines(keepends=True)

# Find clean_title lines
start_ct = next(i for i, l in enumerate(lines) if 'def clean_title(' in l)
end_ct = next(i for i, l in enumerate(lines[start_ct:], start_ct) if 'def split_bilingual(' in l)

new_clean_title_lines = [
    "def clean_title(filename):\n",
    "    t = filename\n",
    "    if t.endswith('.html'):\n",
    "        t = t[:-5]\n",
    "    t = re.sub(r'^\\d+__', '', t)\n",
    "    t = re.sub(r'^\\d+_', '', t)\n",
    "    t = re.sub(r'(?:_\\d+)?_\\d{8}_\\d{6}.*$', '', t)\n",
    "    t = re.sub(r'_\\d{4,8}$', '', t)\n",
    "    t = re.sub(r'^the_solvers_', '', t, flags=re.I)\n",
    "    t = t.replace('__', ' - ')\n",
    "    t = t.replace('_', ' ')\n",
    "    t = re.sub(r'&\\s*-\\s*|\\s*-\\s*&', '& ', t)\n",
    "    t = re.sub(r'\\s*&\\s*', ' & ', t)\n",
    "    t = re.sub(r'\\s+', ' ', t).strip()\n",
    "    return html.unescape(t)\n\n"
]

# Find split_bilingual lines
start_sb = end_ct
end_sb = next(i for i, l in enumerate(lines[start_sb:], start_sb) if 'def extract_answer_from_solution(' in l)

new_split_bilingual_lines = [
    "def split_bilingual(html_str, default_lang=\"en\"):\n",
    "    if not html_str:\n",
    "        return {\"en\": None, \"hi\": None}\n",
    "    raw = str(html_str)\n\n",
    "    # 1. eqt and hqt spans\n",
    "    if re.search(r'class=[\'\"]?eqt[\'\"]?', raw, re.I):\n",
    "        m_eqt_start = re.search(r'<span[^>]+class=[\'\"]?eqt[\'\"]?[^>]*>', raw, re.I)\n",
    "        m_hqt_start = re.search(r'<span[^>]+class=[\'\"]?hqt[\'\"]?[^>]*>', raw, re.I)\n",
    "        if m_eqt_start and m_hqt_start:\n",
    "            en_val = raw[m_eqt_start.end():m_hqt_start.start()].strip()\n",
    "            en_val = re.sub(r'</span>\\s*$', '', en_val, flags=re.I).strip()\n",
    "            hi_val = raw[m_hqt_start.end():].strip()\n",
    "            hi_val = re.sub(r'</span>\\s*$', '', hi_val, flags=re.I).strip()\n",
    "            return {\"en\": sanitize_html(en_val), \"hi\": sanitize_html(hi_val)}\n",
    "        elif m_eqt_start:\n",
    "            en_val = raw[m_eqt_start.end():].strip()\n",
    "            en_val = re.sub(r'</span>\\s*$', '', en_val, flags=re.I).strip()\n",
    "            return {\"en\": sanitize_html(en_val), \"hi\": None}\n\n",
    "    # 2. lang-en and lang-hi divs\n",
    "    if re.search(r'lang-(?:en|hi)', raw, re.I):\n",
    "        m_en_start = re.search(r'<div[^>]+class=[\'\"][^\'\"]*lang-en[^\'\"]*[\'\"][^>]*>', raw, re.I)\n",
    "        m_hi_start = re.search(r'<div[^>]+class=[\'\"][^\'\"]*lang-hi[^\'\"]*[\'\"][^>]*>', raw, re.I)\n",
    "        if m_en_start and m_hi_start:\n",
    "            en_val = raw[m_en_start.end():m_hi_start.start()].strip()\n",
    "            en_val = re.sub(r'</div>\\s*$', '', en_val, flags=re.I).strip()\n",
    "            hi_val = raw[m_hi_start.end():].strip()\n",
    "            hi_val = re.sub(r'</div>\\s*$', '', hi_val, flags=re.I).strip()\n",
    "            return {\"en\": sanitize_html(en_val), \"hi\": sanitize_html(hi_val)}\n",
    "        elif m_en_start:\n",
    "            en_val = raw[m_en_start.end():].strip()\n",
    "            en_val = re.sub(r'</div>\\s*$', '', en_val, flags=re.I).strip()\n",
    "            return {\"en\": sanitize_html(en_val), \"hi\": None}\n\n",
    "    clean = sanitize_html(raw)\n",
    "    has_hindi = bool(re.search(r'[\\u0900-\\u097F]', clean))\n",
    "    if default_lang == \"hi\" or has_hindi:\n",
    "        return {\"en\": None, \"hi\": clean}\n",
    "    else:\n",
    "        return {\"en\": clean, \"hi\": None}\n\n"
]

lines = lines[:start_ct] + new_clean_title_lines + new_split_bilingual_lines + lines[end_sb:]
content = "".join(lines)

# 4. CURRENT_AFFAIRS_PATTERN
content = re.sub(
    r"CURRENT_AFFAIRS_PATTERN = re\.compile\(r'current\[_\\s-\]\*affairs\|ca\[_\\s-\]\*202\\d\|monthly\[_\\s-\]\*ca', re\.I\)",
    r"CURRENT_AFFAIRS_PATTERN = re.compile(r'current[_\\s-]*affairs|ca[_\\s-]*202\\d|monthly[_\\s-]*ca|advanced[_\\s-]*gk', re.I)",
    content
)

# 5. parse_t5 positional mapping
old_t5_loop = """        sec_name = get_section_for_index(idx)
        q_extra = q.get("subsection") or q.get("section") or q.get("subject") or ""
        subj, subj_src = tag_question_subject(q_bilingual, q.get("solution", ""), sec_name, q_extra_label=q_extra)"""

new_t5_loop = """        sec_name = get_section_for_index(idx)
        q_extra = q.get("subsection") or q.get("section") or q.get("subject") or ""
        subj, subj_src = tag_question_subject(q_bilingual, q.get("solution", ""), sec_name, q_extra_label=q_extra)

        # Positional subject mapping for 100Q SSC CGL Tier-1 tests with PART A-D
        if len(raw_qs) == 100 and [s.get("name") for s in sections_list] == ["PART A", "PART B", "PART C", "PART D"]:
            if sec_name == "PART A":
                subj, subj_src = "Reasoning", "positional"
            elif sec_name == "PART B":
                subj, subj_src = "General Awareness", "positional"
            elif sec_name == "PART C":
                subj, subj_src = "Quantitative Aptitude", "positional"
            elif sec_name == "PART D":
                subj, subj_src = "English", "positional\""""

assert old_t5_loop in content, "old_t5_loop not found"
content = content.replace(old_t5_loop, new_t5_loop)

# 6. CGL Tier-2 150Q positional mapping in main()
old_sections_check = """            if raw_sections and len(raw_sections) > 1:
                sections_list = raw_sections
                sections_source = "original"
            elif raw_sections and len(raw_sections) == 1 and raw_sections[0].get("name") != "General":
                sections_list = raw_sections
                sections_source = "original"
            elif cls_info["category"] == "SSC CGL" and q_cnt == 100:"""

new_sections_check = """            if raw_sections and len(raw_sections) > 1:
                sections_list = raw_sections
                sections_source = "original"
            elif raw_sections and len(raw_sections) == 1 and raw_sections[0].get("name") != "General":
                sections_list = raw_sections
                sections_source = "original"
            elif is_cgl_tier2_150:
                # The 19 Tier-2 mocks without sectionsData: verified 30/30/45/25/20 positional layout
                sections_list = [
                    {"name": "Section 1: Mathematical Abilities", "first_q": 1, "last_q": 30, "duration_seconds": None, "marks": 3.0, "negative": -1.0, "qualifying": False},
                    {"name": "Section 2: Reasoning and General Intelligence", "first_q": 31, "last_q": 60, "duration_seconds": None, "marks": 3.0, "negative": -1.0, "qualifying": False},
                    {"name": "Section 3: English Language and Comprehension", "first_q": 61, "last_q": 105, "duration_seconds": None, "marks": 3.0, "negative": -1.0, "qualifying": False},
                    {"name": "Section 4: General Awareness", "first_q": 106, "last_q": 130, "duration_seconds": None, "marks": 3.0, "negative": -1.0, "qualifying": False},
                    {"name": "Section 5: Computer Knowledge Module", "first_q": 131, "last_q": 150, "duration_seconds": None, "marks": 3.0, "negative": -1.0, "qualifying": True}
                ]
                sections_source = "positional_verified"
                sections_unknown = False
                for idx, q in enumerate(test_content["questions"]):
                    if idx < 30:
                        q["section"] = "Section 1: Mathematical Abilities"
                        q["subject"] = "Quantitative Aptitude"
                    elif idx < 60:
                        q["section"] = "Section 2: Reasoning and General Intelligence"
                        q["subject"] = "Reasoning"
                    elif idx < 105:
                        q["section"] = "Section 3: English Language and Comprehension"
                        q["subject"] = "English"
                    elif idx < 130:
                        q["section"] = "Section 4: General Awareness"
                        q["subject"] = "General Awareness"
                    else:
                        q["section"] = "Section 5: Computer Knowledge Module"
                        q["subject"] = "Computer Knowledge"
                        q["qualifying"] = True
                    q["subject_source"] = "positional"
            elif cls_info["category"] == "SSC CGL" and q_cnt == 100:"""

assert old_sections_check in content, "old_sections_check not found"
content = content.replace(old_sections_check, new_sections_check)

build_path.write_text(content, encoding='utf-8')
print("Successfully modified ingestion/build.py")
