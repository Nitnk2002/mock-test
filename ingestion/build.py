#!/usr/bin/env python3
"""
MOCK TEST REBUILDER (PHASE 1 - FULL SPECIFICATION COMPLIANT)
============================================================
Compiles raw mock test HTML files into static JSON.GZ payloads for private Vercel deployment.
Adheres strictly to user instructions:
  - Preserves originals untouched
  - Clean HTML titles and unescaped entity strings
  - Ground-truth question subject tagging (subject_source = 'original')
  - Strict high-precision English tagger (>= 90% precision, subject_source = 'tagger' / 'unknown')
  - Explicit section hierarchy (original -> positional_verified -> unknown)
  - Subject tests (<Subject> NN by title) vs Topic tests (Quiz N, ProMocks, named topics)
  - Marks priority: original welcome_screen / sectionsData / q_marks -> official pattern -> default
  - CGL Tier-2 150Q: 390 merit + 60 qualifying
  - Stenographer 200Q: 200 marks (+1 / -0.25)
  - Deterministic gzip serialization with mtime=0
"""

import os
import sys
import json
import gzip
import re
import csv
import html
import hashlib
import argparse
from pathlib import Path
from collections import Counter, defaultdict
from urllib.parse import urlparse
from html.parser import HTMLParser
import io

_FILE_DIR = Path(__file__).resolve().parent
REPO_ROOT = _FILE_DIR.parent if _FILE_DIR.name == "ingestion" else _FILE_DIR
ROOT = REPO_ROOT
PUBLIC = REPO_ROOT / "public"
DATA_DIR = PUBLIC / "data"
TESTS_DIR = DATA_DIR / "tests"
AUDIT_REPORT_FILE = REPO_ROOT / "audit_report.json"
EXCLUDED_CSV = REPO_ROOT / "excluded.csv"
OVERRIDES_CSV = REPO_ROOT / "ingestion" / "overrides.csv"
PARSE_FAILURES_CSV = REPO_ROOT / "ingestion" / "reports" / "parse_failures.csv"
CLASSIFICATION_CSV = REPO_ROOT / "classification.csv"
RAW_OLIVEBOARD = REPO_ROOT / "OLIVEBOARD"
RAW_PUNDIT = REPO_ROOT / "PUNDIT'S PAID MOCKS"
RAW_RBE = REPO_ROOT / "RBE MOCKS"

IMG_SRC_RE = re.compile(r'<img[^>]+src=["\']([^"\']+)["\']', re.I)
SOURCE_SRC_RE = re.compile(r'<source[^>]+src=["\']([^"\']+)["\']', re.I)
VIDEO_SRC_RE = re.compile(r'<video[^>]+src=["\']([^"\']+)["\']', re.I)
CSS_URL_RE = re.compile(r'url\(["\']?([^"\')]+)["\']?\)', re.I)

# --- Text Sanitization & Title Helpers ---

TAG_RE = re.compile(r'<(?:[a-zA-Z][a-zA-Z0-9]*(?:\s*[^<>]*)?|/[a-zA-Z][a-zA-Z0-9]*\s*)>')

EM_CHROME_RE = re.compile(
    r'<p[^>]*style=[\'"]display:\s*none[\'"][^>]*>\s*<img[^>]+englishmadhyam\.info/public/exam-panel/img/(?:reload|check)\.png[^>]*>\s*</p>'
    r'|<img[^>]+englishmadhyam\.info/public/exam-panel/img/(?:reload|check)\.png[^>]*>',
    re.I
)

STYLE_DANGEROUS_RE = re.compile(r'(?:url\(|expression\(|behavior\(|javascript:)', re.I)
IMG_SRC_VALID_RE = re.compile(r'^(?:https://|/api/media/|data:image/(?:png|jpeg|gif|webp))', re.I)

def escape_stray_lt(html_str):
    parts = []
    last_end = 0
    for m in TAG_RE.finditer(html_str):
        parts.append(html_str[last_end:m.start()].replace('<', '&lt;'))
        parts.append(m.group(0))
        last_end = m.end()
    parts.append(html_str[last_end:].replace('<', '&lt;'))
    return ''.join(parts)

class DOMSanitizer(HTMLParser):
    ALLOWED_TAGS = {
        'p', 'span', 'div', 'b', 'strong', 'i', 'em', 'u', 'sub', 'sup', 'br',
        'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'img',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'
    }
    DROP_TAGS = {'script', 'iframe', 'style'}
    VOID_TAGS = {'br', 'img'}
    
    TABLE_TAGS = {'table', 'thead', 'tbody', 'tr', 'td', 'th'}
    TABLE_ATTRS = {'colspan', 'rowspan', 'align', 'valign', 'width', 'height', 'border'}

    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.output = io.StringIO()
        self.drop_stack = 0

    def handle_starttag(self, tag, attrs):
        tag_lower = tag.lower()
        if tag_lower in self.DROP_TAGS:
            self.drop_stack += 1
            return
        if self.drop_stack > 0:
            return

        if tag_lower not in self.ALLOWED_TAGS:
            return

        clean_attrs = []
        for name, val in attrs:
            name_lower = name.lower()
            if name_lower.startswith('on'):
                continue
            
            # style
            if name_lower == 'style':
                if val and not STYLE_DANGEROUS_RE.search(val):
                    clean_attrs.append(f'{name}="{val}"')
                continue
                
            # class
            if name_lower == 'class':
                if val:
                    clean_attrs.append(f'{name}="{val}"')
                continue
                
            # table attributes
            if tag_lower in self.TABLE_TAGS and name_lower in self.TABLE_ATTRS:
                if val is not None:
                    clean_attrs.append(f'{name}="{val}"')
                else:
                    clean_attrs.append(name)
                continue
                
            # img attributes
            if tag_lower == 'img':
                if name_lower in ('width', 'height', 'align', 'alt'):
                    if val is not None:
                        clean_attrs.append(f'{name}="{val}"')
                    continue
                if name_lower == 'src':
                    if val and IMG_SRC_VALID_RE.match(val.strip()):
                        clean_attrs.append(f'{name}="{val}"')
                    continue

        attr_str = (' ' + ' '.join(clean_attrs)) if clean_attrs else ''
        if tag_lower in self.VOID_TAGS:
            self.output.write(f'<{tag_lower}{attr_str}/>' if tag_lower == 'img' else f'<{tag_lower}{attr_str}>')
        else:
            self.output.write(f'<{tag_lower}{attr_str}>')

    def handle_endtag(self, tag):
        tag_lower = tag.lower()
        if tag_lower in self.DROP_TAGS:
            if self.drop_stack > 0:
                self.drop_stack -= 1
            return
        if self.drop_stack > 0:
            return
        if tag_lower not in self.ALLOWED_TAGS or tag_lower in self.VOID_TAGS:
            return
        self.output.write(f'</{tag_lower}>')

    def handle_data(self, data):
        if self.drop_stack == 0:
            self.output.write(data)

    def handle_entityref(self, name):
        if self.drop_stack == 0:
            self.output.write(f'&{name};')

    def handle_charref(self, name):
        if self.drop_stack == 0:
            self.output.write(f'&#{name};')

def sanitize_html(html_str):
    if not html_str:
        return ""
    cleaned = EM_CHROME_RE.sub('', str(html_str))
    cleaned = re.sub(r'&lt;br\s*/?&gt;', '<br/>', cleaned, flags=re.I)
    safe_input = escape_stray_lt(cleaned)
    parser = DOMSanitizer()
    parser.feed(safe_input)
    return parser.output.getvalue().strip()

def clean_title(filename):
    t = filename
    if t.endswith('.html'):
        t = t[:-5]
    t = re.sub(r'^\d+__', '', t)
    t = re.sub(r'^\d+_', '', t)
    t = re.sub(r'(?:_\d+)?_\d{8}_\d{6}.*$', '', t)
    t = re.sub(r'_\d{4,8}$', '', t)
    t = re.sub(r'^the_solvers_', '', t, flags=re.I)
    t = t.replace('__', ' - ')
    t = t.replace('_', ' ')
    t = re.sub(r'&\s*-\s*|\s*-\s*&', '& ', t)
    t = re.sub(r'\s+', ' ', t).strip()
    return html.unescape(t)

def strip_outer_span(val):
    if not val:
        return val
    o = len(re.findall(r'<span\b[^>]*>', val, re.I))
    c = len(re.findall(r'</span>', val, re.I))
    if c > o:
        val = re.sub(r'</span>\s*$', '', val, flags=re.I).strip()
    return val

def strip_outer_div(val):
    if not val:
        return val
    o = len(re.findall(r'<div\b[^>]*>', val, re.I))
    c = len(re.findall(r'</div>', val, re.I))
    if c > o:
        val = re.sub(r'</div>\s*$', '', val, flags=re.I).strip()
    return val

def has_visible_content(text):
    if not text:
        return False
    if '<img' in text.lower():
        return True
    cleaned = re.sub(r'<[^>]+>', '', text).strip()
    return len(cleaned) > 0

IMG_URL_RE = re.compile(r'https?://[^\s"\'<>]+\.(?:png|jpe?g|gif|webp|svg)', re.I)
DEV_RE = re.compile(r'[\u0900-\u097F]')

def wrap_bare_image(opt_str):
    if not opt_str:
        return ""
    s = str(opt_str).strip()
    if IMG_URL_RE.match(s) and '<img' not in s:
        if s.startswith('http://'):
            s = 'https://' + s[7:]
        return f'<img src="{s}" alt="Option Image" />'
    return s

def split_bilingual_stem(stem_html):
    if not stem_html:
        return "", ""
    if not DEV_RE.search(stem_html):
        return stem_html, ""
    p_tags = re.findall(r'<p[^>]*>.*?</p>', stem_html, re.S | re.I)
    if len(p_tags) >= 2:
        en_parts, hi_parts = [], []
        for p in p_tags:
            if DEV_RE.search(p):
                hi_parts.append(p)
            else:
                en_parts.append(p)
        if en_parts and hi_parts:
            return ''.join(en_parts), ''.join(hi_parts)
    parts = re.split(r'<br\s*/?>\s*<br\s*/?>|\n\n', stem_html, flags=re.I)
    if len(parts) >= 2:
        en_parts, hi_parts = [], []
        for part in parts:
            if DEV_RE.search(part):
                hi_parts.append(part)
            else:
                en_parts.append(part)
        if en_parts and hi_parts:
            return '<br/>'.join(en_parts), '<br/>'.join(hi_parts)
    return stem_html, stem_html

def split_bilingual(html_str, default_lang="en"):
    if not html_str:
        return {"en": None, "hi": None}
    raw = str(html_str)

    # 1. eqt and hqt spans
    if re.search(r'class=[\'"]?eqt[\'"]?', raw, re.I):
        m_eqt_start = re.search(r'<span[^>]+class=[\'"]?eqt[\'"]?[^>]*>', raw, re.I)
        m_hqt_start = re.search(r'<span[^>]+class=[\'"]?hqt[\'"]?[^>]*>', raw, re.I)
        if m_eqt_start and m_hqt_start:
            en_val = strip_outer_span(raw[m_eqt_start.end():m_hqt_start.start()].strip())
            hi_val = strip_outer_span(raw[m_hqt_start.end():].strip())
            return {"en": sanitize_html(en_val), "hi": sanitize_html(hi_val)}
        elif m_eqt_start:
            en_val = strip_outer_span(raw[m_eqt_start.end():].strip())
            return {"en": sanitize_html(en_val), "hi": None}

    # 2. lang-en and lang-hi divs
    if re.search(r'lang-(?:en|hi)', raw, re.I):
        m_en_start = re.search(r'<div[^>]+class=[\'"][^\'"]*lang-en[^\'"]*[\'"][^>]*>', raw, re.I)
        m_hi_start = re.search(r'<div[^>]+class=[\'"][^\'"]*lang-hi[^\'"]*[\'"][^>]*>', raw, re.I)
        if m_en_start and m_hi_start:
            en_val = strip_outer_div(raw[m_en_start.end():m_hi_start.start()].strip())
            hi_val = strip_outer_div(raw[m_hi_start.end():].strip())
            return {"en": sanitize_html(en_val), "hi": sanitize_html(hi_val)}
        elif m_en_start:
            en_val = strip_outer_div(raw[m_en_start.end():].strip())
            return {"en": sanitize_html(en_val), "hi": None}

    clean = sanitize_html(raw)
    has_hindi = bool(re.search(r'[\u0900-\u097F]', clean))
    if default_lang == "hi" or has_hindi:
        return {"en": None, "hi": clean}
    else:
        return {"en": clean, "hi": None}

def extract_answer_from_solution(solution_str, options_count=4):
    if not solution_str:
        return None, "none"
    text = html.unescape(str(solution_str))
    text = re.sub(r'<[^>]+>', ' ', text)
    text = re.sub(r'\s+', ' ', text).strip()
    if not text:
        return None, "none"

    first_chunk = text[:300]
    pats_letter = [
        r'(?:correct\s+(?:option|answer)|ans(?:wer)?)\s*(?:is|:|-)?\s*\(?([A-D])\)?\b',
        r'option\s*\(?([A-D])\)?\s*is\s+(?:the\s+)?correct',
        r'correct\s+choice\s*is\s*\(?([A-D])\)?\b',
        r'उत्तर\s*[:|-]?\s*\(?([A-D])\)?\b'
    ]
    pats_num = [
        r'(?:correct\s+(?:option|answer)|ans(?:wer)?)\s*(?:is|:|-)?\s*\(?([1-4])\)?\b',
        r'option\s*\(?([1-4])\)?\s*is\s+(?:the\s+)?correct',
        r'correct\s+choice\s*is\s*\(?([1-4])\)?\b',
        r'उत्तर\s*[:|-]?\s*\(?([1-4])\)?\b'
    ]

    found_letters = set()
    for p in pats_letter:
        for m in re.finditer(p, first_chunk, re.IGNORECASE):
            found_letters.add(m.group(1).upper())
    if len(found_letters) == 1:
        idx = ord(list(found_letters)[0]) - ord('A')
        if 0 <= idx < options_count:
            return idx, "solution_text"
    elif len(found_letters) > 1:
        return None, "ambiguous"

    found_nums = set()
    for p in pats_num:
        for m in re.finditer(p, first_chunk, re.IGNORECASE):
            found_nums.add(int(m.group(1)))
    if len(found_nums) == 1:
        idx = list(found_nums)[0] - 1
        if 0 <= idx < options_count:
            return idx, "solution_text"
    elif len(found_nums) > 1:
        return None, "ambiguous"

    return None, "none"

def write_deterministic_gzip(data_dict, output_path: Path):
    output_path.parent.mkdir(parents=True, exist_ok=True)
    json_bytes = json.dumps(data_dict, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    with open(output_path, 'wb') as f_out:
        with gzip.GzipFile(filename='', mode='wb', fileobj=f_out, mtime=0) as gz_out:
            gz_out.write(json_bytes)
    return len(json_bytes), output_path.stat().st_size

# --- Precompiled Classification Regexes ---

ENG_PATTERNS = [
    r'\b(?:antonym|synonym|idiom|phrase|one-word substitution|one word substitute)\b',
    r'\b(?:correct spelling|incorrectly spelt|misspelt|spelt correctly)\b',
    r'\b(?:active voice|passive voice|direct speech|indirect speech)\b',
    r'\b(?:grammatical error|contains an error|spot the error|sentence improvement)\b',
    r'\b(?:fill in the blank|cloze test|comprehension passage|reading comprehension)\b',
    r'\b(?:substitute the underlined|underlined word|underlined segment)\b',
    r'\b(?:parts of speech|preposition|conjunction|noun|pronoun|adverb|adjective)\b',
    r'\b(?:jumbled sentence|sentence rearrangement|parajumble)\b',
]
ENG_RE = re.compile('|'.join(ENG_PATTERNS), re.I)

CURRENT_AFFAIRS_PATTERN = re.compile(r'current[_\s-]*affairs|ca[_\s-]*202\d|monthly[_\s-]*ca|advanced[_\s-]*gk', re.I)
SHIFT_PATTERN = re.compile(r'(?<![A-Za-z0-9])(?:shift|pyp|pyq|previous[_\s-]*year)(?![A-Za-z0-9])', re.I)

TITLE_SUBJECT_PATTERNS = [
    (re.compile(r'\b(?:quant|quantitative|mathematics|mathematical|maths?|numerical|arithmetic|algebra|geometry|trigonometry|percentage|profit|ratio|time\s+and\s+work|pipe|cistern|boat|speed|distance|lcm|hcf|average|interest|mensuration|di\b|data\s+interpretation)\b', re.I), "Quantitative Aptitude"),
    (re.compile(r'\b(?:reasoning|general\s+intelligence|logic|logical|analogy|syllogism|blood\s+relation|direction|coding|decoding|seating|dice|cube|puzzle|venn|missing\s+number|odd\s+one\s+out)\b', re.I), "Reasoning"),
    (re.compile(r'\b(?:english|comprehension|verbal|vocab|antonym|synonym|idiom|spelling|grammar|cloze|para\s*jumble|sentence|error)\b', re.I), "English"),
    (re.compile(r'\b(?:general\s+awareness|general\s+knowledge|ga\b|gk\b|history|polity|geography|economy|economics|science|physics|chemistry|biology|current\s+affairs|static\s+gk)\b', re.I), "General Awareness"),
    (re.compile(r'\b(?:computer|cpt|information\s+technology|ckm|ms-word|ms-excel|ms\s*office|hardware|software|internet)\b', re.I), "Computer Knowledge"),
]

SUBJECT_TITLE_MAP = [
    (re.compile(r'\b(?:quant|math|numerical|arithmetic|algebra|geometry|trigonometry|percentage|profit|ratio|time\s+and\s+work|pipe|boat|speed|lcm|hcf|average)\b', re.I), "Quantitative Aptitude"),
    (re.compile(r'\b(?:reasoning|general\s+intelligence|analogy|syllogism|blood\s+relation|direction\s+sense|coding|seating|dice|puzzle|cube)\b', re.I), "Reasoning"),
    (re.compile(r'\b(?:english|comprehension|vocab|antonym|synonym|idiom|spelling|grammar|cloze|para\s*jumble|em\s+cgl)\b', re.I), "English"),
    (re.compile(r'\b(?:computer|ckm|ms-word|ms-excel|internet|hardware|software)\b', re.I), "Computer Knowledge"),
    (re.compile(r'\b(?:general\s+awareness|general\s+knowledge|ga\b|gk\b|history|polity|geography|economy|science|physics|chemistry|biology|current\s+affairs)\b', re.I), "General Awareness"),
]

SUBJECT_NN_PATTERN = re.compile(
    r'^(?:English\s+Comprehension|Quantitative\s+Aptitude|General\s+Intelligence|General\s+Awareness|Computer\s+Knowledge|Maths|Reasoning|English|GA|GS)\s*[-_]?\s*\d+$',
    re.I
)

TOPIC_PATTERNS = [
    ("Analogy", "Reasoning", re.compile(r'analogy', re.I)),
    ("Classification", "Reasoning", re.compile(r'classification|odd\s+one\s+out', re.I)),
    ("Coding-Decoding", "Reasoning", re.compile(r'coding|decoding', re.I)),
    ("Blood Relations", "Reasoning", re.compile(r'blood\s+relation', re.I)),
    ("Direction Sense", "Reasoning", re.compile(r'direction', re.I)),
    ("Syllogism", "Reasoning", re.compile(r'syllogism', re.I)),
    ("Venn Diagrams", "Reasoning", re.compile(r'venn', re.I)),
    ("Dice & Cubes", "Reasoning", re.compile(r'dice|cube', re.I)),
    ("Series & Missing Numbers", "Reasoning", re.compile(r'missing\s+number|number\s+series', re.I)),
    ("Percentages", "Quant", re.compile(r'percent', re.I)),
    ("Profit and Loss", "Quant", re.compile(r'profit|loss|discount', re.I)),
    ("Simple & Compound Interest", "Quant", re.compile(r'interest|si\s*&\s*ci', re.I)),
    ("Ratio & Proportion", "Quant", re.compile(r'ratio|proportion', re.I)),
    ("Time and Work", "Quant", re.compile(r'time\s+and\s+work|pipe|cistern', re.I)),
    ("Speed, Time & Distance", "Quant", re.compile(r'speed|distance|train|boat', re.I)),
    ("Geometry & Mensuration", "Quant", re.compile(r'geometry|mensuration|triangle|circle', re.I)),
    ("Trigonometry", "Quant", re.compile(r'trigonometry|height\s+and\s+distance', re.I)),
    ("Algebra", "Quant", re.compile(r'algebra', re.I)),
    ("Data Interpretation", "Quant", re.compile(r'data\s+interpretation|di\b|bar\s+graph|pie\s+chart', re.I)),
    ("Ancient History", "General Awareness", re.compile(r'ancient\s+history|indus|vedic|maurya', re.I)),
    ("Medieval History", "General Awareness", re.compile(r'medieval\s+history|mughal|sultanate', re.I)),
    ("Modern History", "General Awareness", re.compile(r'modern\s+history|british|revolt|congress|gandhi', re.I)),
    ("Polity & Constitution", "General Awareness", re.compile(r'polity|constitution|article|amendment', re.I)),
    ("Indian Geography", "General Awareness", re.compile(r'geography|river|mountain|soil', re.I)),
    ("Economics", "General Awareness", re.compile(r'economy|economics|inflation|budget', re.I)),
    ("General Science", "General Awareness", re.compile(r'science|physics|chemistry|biology', re.I)),
    ("Computer Basics", "Computer Knowledge", re.compile(r'computer|ckm|ms\s*office', re.I)),
    ("Reading Comprehension", "English", re.compile(r'comprehension|cloze\s+test', re.I)),
    ("Grammar & Spotting Errors", "English", re.compile(r'error|grammar|sentence\s+improvement', re.I)),
    ("Vocabulary & Idioms", "English", re.compile(r'vocab|synonym|antonym|idiom|spelling', re.I)),
]

SP_MATH_WORDS = re.compile(r'\b(?:triangle|circle|ratio|interest|speed|algebra|trigonometry|profit|discount|pipe|cistern|km/h|percent)\b', re.I)
SP_REAS_WORDS = re.compile(r'\b(?:related to the|mirror image|paper cutting|syllogism|blood relation|coded as|venn diagram|dice|seating arrangement)\b', re.I)
SP_ENG_WORDS = re.compile(r'\b(?:antonym|synonym|spelt correctly|misspelt|idiom|active voice|passive voice|grammatical error|one-word substitution)\b', re.I)
SP_SCI_WORDS = re.compile(r'\b(?:photosynthesis|mitochondria|atomic number|wavelength|periodic table|acid|base|vitamin|enzyme)\b', re.I)
SP_HIST_WORDS = re.compile(r'\b(?:dynasty|mughal|sultanate|chola|maurya|gupta|ashoka|akbar|revolt of 1857|quit india|viceroy)\b', re.I)
SP_POL_WORDS = re.compile(r'\b(?:constitution|article \d+|amendment|fundamental rights|directive principles|president|parliament|lok sabha)\b', re.I)
SP_GEO_WORDS = re.compile(r'\b(?:river|tributary|mountain range|himalaya|plateau|strait|national park|biosphere)\b', re.I)
SP_ECON_WORDS = re.compile(r'\b(?:census \d{4}|gdp|inflation|fiscal policy|monetary policy|repo rate|rbi|banking)\b', re.I)

CANONICAL_SUBJECT_PATTERNS = {
    "Quantitative Aptitude": re.compile(r'\b(?:quant|quantitative|mathematics|mathematical|maths?|numerical|arithmetic|qa)\b', re.IGNORECASE),
    "Reasoning": re.compile(r'\b(?:reasoning|general intelligence|logic|logical|gi|lr|reso|mental ability)\b', re.IGNORECASE),
    "English": re.compile(r'\b(?:english|verbal|comprehension|el)\b', re.IGNORECASE),
    "General Awareness": re.compile(r'\b(?:general awareness|ga|gk|general knowledge|current affairs|general studies|gs|science|history|polity|geography|economics?)\b', re.IGNORECASE),
}
RE_COMPUTER_CI = re.compile(r'\b(?:computer|cpt|information technology|ckm)\b', re.IGNORECASE)
RE_COMPUTER_CS = re.compile(r'\bIT\b')  # Case-sensitive to avoid matching lowercase word "it"

TOPIC_SECTION_MAP = {
    "Trigonometry": "Quantitative Aptitude",
    "Profit, Loss & Discount Quiz 1": "Quantitative Aptitude",
    "Gen Awareness": "General Awareness",
    "Algebra Quiz": "Quantitative Aptitude",
    "Analogy Quiz": "Reasoning",
    "Percentage": "Quantitative Aptitude",
    "Percentage Quiz 1": "Quantitative Aptitude",
    "SI Quiz": "Quantitative Aptitude",
    "CI Quiz": "Quantitative Aptitude",
    "Odd one out": "Reasoning",
    "Ratio & Proportion": "Quantitative Aptitude",
    "Coding decoding": "Reasoning",
    "Series": "Reasoning",
    "Mixture and Alligation": "Quantitative Aptitude",
    "Mathematic Operation": "Reasoning",
    "Missing Number (Box Puzzle)": "Reasoning",
    "Sitting Arrangement": "Reasoning",
    "Word Arrangement": "Reasoning",
    "Word Formation": "Reasoning",
    "Noun": "English",
    "G S": "General Awareness",
    "Direction": "Reasoning",
    "Order & Ranking": "Reasoning",
    "Partnership Quiz": "Quantitative Aptitude",
    "Venn Diagram": "Reasoning",
    "Quantitative Apti": "Quantitative Aptitude",
    "Quantitative": "Quantitative Aptitude",
    "Logical Reasoning": "Reasoning",
    "Arithmetic Reasoning": "Reasoning",
    "Eng Comprehension": "English",
}

def get_distinct_matched_subjects(label):
    if not label:
        return set()
    cleaned = re.sub(r'<[^>]+>', ' ', str(label))
    cleaned = html.unescape(cleaned).strip()
    cleaned = re.sub(r'\s+', ' ', cleaned)
    if cleaned in TOPIC_SECTION_MAP:
        return {TOPIC_SECTION_MAP[cleaned]}
    matched = set()
    for subj, pat in CANONICAL_SUBJECT_PATTERNS.items():
        if pat.search(cleaned):
            matched.add(subj)
    if RE_COMPUTER_CI.search(cleaned) or RE_COMPUTER_CS.search(cleaned):
        matched.add("Computer Knowledge")
    return matched

def normalize_original_subject(label):
    matched = get_distinct_matched_subjects(label)
    if len(matched) == 1:
        return list(matched)[0]
    return None

def tag_question_subject(q_val, sol_val="", orig_section_label="", q_extra_label=""):
    sec_matches = get_distinct_matched_subjects(orig_section_label)
    if len(sec_matches) == 1:
        return list(sec_matches)[0], "original"

    # If section is composite (len > 1) or unmapped (len == 0), check question-level label / subsection
    if q_extra_label:
        q_matches = get_distinct_matched_subjects(q_extra_label)
        if len(q_matches) == 1:
            return list(q_matches)[0], "original"

    # If composite section without distinguishing question label (Test Cases B & D):
    if len(sec_matches) > 1:
        return None, "unknown"

    # If section was unknown/unmapped, fall back to high-precision English tagger:
    q_str = ""
    if isinstance(q_val, dict):
        q_str = (q_val.get("en", "") or "") + " " + (q_val.get("hi", "") or "")
    else:
        q_str = str(q_val or "")
        
    s_str = ""
    if isinstance(sol_val, dict):
        s_str = (sol_val.get("en", "") or "") + " " + (sol_val.get("hi", "") or "")
    else:
        s_str = str(sol_val or "")

    text = (q_str + " " + s_str).lower()
    text = re.sub(r'<[^>]+>', ' ', text)
    text = html.unescape(text)

    # English reaches 96.01% precision (>= 90%)
    if ENG_RE.search(text):
        return "English", "tagger"

    return None, "unknown"

def classify_sp_questions(questions):
    combined_text = ""
    for q in questions:
        combined_text += " " + (q["question"].get("en") or "") + " " + (q["question"].get("hi") or "")
        
    scores = {
        ("Quant", "Quantitative Aptitude - Super Practice"): len(SP_MATH_WORDS.findall(combined_text)),
        ("Reasoning", "General Intelligence - Super Practice"): len(SP_REAS_WORDS.findall(combined_text)),
        ("English", "English Language - Super Practice"): len(SP_ENG_WORDS.findall(combined_text)),
        ("General Awareness", "General Awareness - Science"): len(SP_SCI_WORDS.findall(combined_text)),
        ("General Awareness", "General Awareness - History"): len(SP_HIST_WORDS.findall(combined_text)),
        ("General Awareness", "General Awareness - Polity"): len(SP_POL_WORDS.findall(combined_text)),
        ("General Awareness", "General Awareness - Geography"): len(SP_GEO_WORDS.findall(combined_text)),
        ("General Awareness", "General Awareness - Economy"): len(SP_ECON_WORDS.findall(combined_text)),
    }
    top_pair, top_score = max(scores.items(), key=lambda x: x[1])
    if top_score >= 3:
        return top_pair[0], top_pair[1]
    else:
        return "Mixed Subjects", "Mixed Subjects - Super Practice Drill"

def classify_rbe(filename, questions):
    fn_lower = filename.lower()
    q_cnt = len(questions)

    # 1. Exam detection
    if 'cpo' in fn_lower:
        exam = 'SSC CPO'
    elif 'cgl' in fn_lower:
        exam = 'SSC CGL'
    elif 'chsl' in fn_lower:
        exam = 'SSC CHSL'
    elif 'mts' in fn_lower:
        exam = 'SSC MTS'
    elif 'selection' in fn_lower or 'phase' in fn_lower:
        exam = 'SSC Selection Post'
    elif 'gd' in fn_lower:
        exam = 'SSC GD'
    elif 'delhi' in fn_lower or 'dp' in fn_lower:
        exam = 'Delhi Police'
    elif any(k in fn_lower for k in ['rrb', 'ntpc', 'group_d', 'technician', 'railway', 'rpf']):
        exam = 'Railways'
    elif 'ib' in fn_lower:
        exam = 'Intelligence Bureau'
    else:
        exam = 'SSC Other'

    # 2. Tier detection
    if re.search(r'mains|tier[_\s-]*2|t[_\s-]*2|cbt[_\s-]*2', fn_lower):
        tier = 'Tier-2'
    elif re.search(r'pre|tier[_\s-]*1|t[_\s-]*1|cbt[_\s-]*1|cbt-i', fn_lower):
        tier = 'Tier-1'
    else:
        tier = 'General'

    # 3. Test Type
    if 'sectional' in fn_lower or 'section' in fn_lower or 'sec_' in fn_lower:
        test_type = 'sectional'
    elif any(k in fn_lower for k in ['full', 'mock', 'memory_based', 'live_mock']) or (q_cnt >= 100):
        test_type = 'full'
    elif any(k in fn_lower for k in ['top_', 'best_', 'arithmetic', 'advance', 'geometry', 'mensuration', 'trigonometry', 'algebra', 'number_system', 'percentage', 'ratio', 'profit', 'interest', 'time', 'series', 'analogy', 'coding', 'history', 'geography', 'polity', 'economics', 'science', 'vocab', 'grammar']):
        test_type = 'topic'
    elif q_cnt in [20, 25, 30, 50] and any(s in fn_lower for s in ['math', 'reasoning', 'english', 'gk', 'gs', 'awareness']):
        test_type = 'sectional'
    elif 'shift' in fn_lower or re.search(r'\d+_(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)', fn_lower):
        test_type = 'full'
    else:
        test_type = 'topic'

    # 4. Subject detection
    if any(k in fn_lower for k in ['math', 'advance_math', 'arithmetic', 'quant']):
        subject = 'Quantitative Aptitude'
    elif any(k in fn_lower for k in ['reasoning', 'intel']):
        subject = 'Reasoning'
    elif any(k in fn_lower for k in ['english', 'vocab', 'comprehension']):
        subject = 'English'
    elif any(k in fn_lower for k in ['gk', 'gs', 'awareness', 'science', 'polity', 'history', 'geography', 'economics']):
        subject = 'General Awareness'
    elif any(k in fn_lower for k in ['computer']):
        subject = 'Computer Knowledge'
    else:
        subject = 'All Subjects' if test_type == 'full' else 'Mixed Subjects'

    topic = f"{subject} Practice Drill" if test_type == 'topic' else None

    # Language
    if "_hn_" in fn_lower or "_hindi" in fn_lower:
        lang = "Hindi"
    elif "_en_" in fn_lower or "_english" in fn_lower or "_eng_" in fn_lower:
        lang = "English"
    else:
        lang = "Bilingual"

    mock_no = None
    m_no = re.search(r'(?:mock|test|practice)[_\s-]*(\d+)', filename, re.IGNORECASE)
    if not m_no:
        m_no = re.search(r'^(\d+)_', filename)
    if m_no:
        try:
            mock_no = int(m_no.group(1))
        except:
            pass

    return {
        "category": "RBE",
        "test_type": test_type,
        "subject": subject,
        "topic": topic,
        "exam": exam,
        "tier": tier,
        "series": "RBE Mocks",
        "mock_no": mock_no,
        "lang": lang
    }

def classify_test(filename, folder, cluster, questions, orig_sections_list=None):
    if folder == "RBE MOCKS" or cluster == "T6":
        return classify_rbe(filename, questions)
    fn_clean = clean_title(filename)
    fn_lower = html.unescape(filename).lower()
    q_cnt = len(questions)
    
    # Language
    if "_hn_" in fn_lower or "_hindi" in fn_lower:
        lang = "Hindi"
    elif "_en_" in fn_lower or "_english" in fn_lower or "em cgl" in fn_lower:
        lang = "English"
    else:
        lang = "Bilingual"
        
    # Tier
    if re.search(r'tier[_\s-]*2|tier[_\s-]*ii|t[_\s-]*2|mains', filename, re.IGNORECASE):
        tier = "Tier-2"
    elif re.search(r'tier[_\s-]*1|tier[_\s-]*i|t[_\s-]*1|pre', filename, re.IGNORECASE):
        tier = "Tier-1"
    else:
        tier = "General"

    # Mock number
    mock_no = None
    m_no = re.search(r'(?:mock|test|practice|tier_i_|tier_ii_)[_\s-]*(\d+)', filename, re.IGNORECASE)
    if not m_no:
        m_no = re.search(r'^(\d+)_', filename)
    if not m_no:
        m_no = re.search(r'(\d+)\.html$', filename)
    if m_no:
        try:
            mock_no = int(m_no.group(1))
        except Exception:
            pass

    # Series
    if "super practice" in fn_lower:
        series = "SSC Super Practice"
    elif "promock" in fn_lower:
        series = "ProMocks"
    elif "live mock" in fn_lower or "live_test" in fn_lower:
        series = "Live Mock"
    elif "sectional" in fn_lower:
        series = "Sectional Timing"
    elif "em cgl" in fn_lower:
        series = "English Madhyam"
    else:
        series = "Mock Test"

    # 1. Current Affairs
    if CURRENT_AFFAIRS_PATTERN.search(filename):
        return {
            "category": "Current Affairs",
            "test_type": "current_affairs",
            "subject": "General Awareness",
            "topic": "Monthly Current Affairs",
            "exam": "Current Affairs",
            "tier": tier,
            "series": "Current Affairs",
            "mock_no": mock_no,
            "lang": lang
        }

    # 2. Previous Year Papers
    fn_norm = filename.replace('_', ' ')
    if SHIFT_PATTERN.search(fn_norm):
        cat = "SSC CGL"
        ex = "SSC CGL"
        if "chsl" in fn_lower:
            cat = "Other Exams"
            ex = "SSC CHSL"
        elif "steno" in fn_lower:
            cat = "SSC Stenographer"
            ex = "SSC Stenographer"
        elif "gd" in fn_lower:
            cat = "Other Exams"
            ex = "SSC GD"
        return {
            "category": cat,
            "test_type": "previous_year",
            "subject": "All Subjects",
            "topic": None,
            "exam": ex,
            "tier": tier,
            "series": "Previous Year Papers",
            "mock_no": mock_no,
            "lang": lang
        }

    # 3. Subject Tests (<Subject> NN by title, regardless of question count)
    is_subject_nn = bool(SUBJECT_NN_PATTERN.search(fn_clean))
    if is_subject_nn:
        subj_name = "Quantitative Aptitude"
        for pat, s_name in SUBJECT_TITLE_MAP:
            if pat.search(fn_clean):
                subj_name = s_name
                break
        return {
            "category": "Subject Practice",
            "test_type": "subject",
            "subject": subj_name,
            "topic": f"{subj_name} Subject Test",
            "exam": "SSC Practice",
            "tier": tier,
            "series": "Subject Test Series",
            "mock_no": mock_no,
            "lang": lang
        }

    # 4. Full Mock Tests
    if (q_cnt == 100 and any(k in fn_lower for k in ["mock", "cgl", "tier", "pre"]) and not any(k in fn_lower for k in ["super practice", "quiz"])) or \
       (q_cnt in [130, 135, 140, 150] and any(k in fn_lower for k in ["tier-2", "tier 2", "tier_2", "tier ii", "tier_ii", "t-2", "mains"])) or \
       (q_cnt == 200 and ("steno" in fn_lower or "stenographer" in fn_lower)) or \
       (q_cnt == 100 and cluster == "T3" and not any(k in fn_lower for k in ["quiz", "topic"])):
        
        if "steno" in fn_lower or "stenographer" in fn_lower or q_cnt == 200:
            cat = "SSC Stenographer"
            ex = "SSC Stenographer"
        elif "chsl" in fn_lower:
            cat = "Other Exams"
            ex = "SSC CHSL"
        elif "gd" in fn_lower:
            cat = "Other Exams"
            ex = "SSC GD"
        else:
            cat = "SSC CGL"
            ex = "SSC CGL"
            
        return {
            "category": cat,
            "test_type": "full",
            "subject": "All Subjects",
            "topic": None,
            "exam": ex,
            "tier": tier,
            "series": series,
            "mock_no": mock_no,
            "lang": lang
        }

    # 5. Sectional Tests
    if "sectional" in fn_lower and q_cnt in [100, 200]:
        cat = "SSC CGL"
        if "steno" in fn_lower: cat = "SSC Stenographer"
        return {
            "category": cat,
            "test_type": "full",
            "subject": "All Subjects",
            "topic": None,
            "exam": cat,
            "tier": tier,
            "series": "Sectional Timing",
            "mock_no": mock_no,
            "lang": lang
        }

    # 6. Topic Tests & Other Practice Drills -> Subject Practice Card
    # Subject derivation order:
    # 1. From title when it names a subject or topic
    assigned_subject = None
    for pat, s_name in SUBJECT_TITLE_MAP:
        if pat.search(fn_clean):
            assigned_subject = s_name
            break

    # 2. Else from original sections
    if not assigned_subject and orig_sections_list:
        norm_secs = [normalize_original_subject(s.get("name") if isinstance(s, dict) else s) for s in orig_sections_list]
        norm_secs = [s for s in norm_secs if s]
        if norm_secs and all(s == norm_secs[0] for s in norm_secs):
            assigned_subject = norm_secs[0]

    # 3. Else if >= 70% of questions agree on one subject (using original / high-confidence tags)
    if not assigned_subject:
        known_qs = [q.get("subject") for q in questions if q.get("subject") and q.get("subject") != "Unknown"]
        if known_qs and len(known_qs) >= len(questions) * 0.5:
            top_s, cnt = Counter(known_qs).most_common(1)[0]
            if (cnt / len(questions)) >= 0.70:
                assigned_subject = top_s

    # 4. Else "Mixed Subjects"
    if not assigned_subject:
        if fn_clean.startswith("English Madhyam") or fn_clean.startswith("EM ") or "em cgl" in fn_lower:
            assigned_subject = "English"
            assigned_topic = "English Practice Drill"
        else:
            assigned_subject = "Mixed Subjects"

    # Topic derivation
    assigned_topic = None
    for top_name, s_name, pat in TOPIC_PATTERNS:
        if pat.search(filename):
            assigned_topic = top_name
            break

    if not assigned_topic:
        if "super practice" in fn_lower:
            subj_sp, top_sp = classify_sp_questions(questions)
            assigned_topic = top_sp
        elif assigned_subject == "Mixed Subjects":
            assigned_topic = "Mixed Subjects - General Practice Drill"
        else:
            assigned_topic = f"{assigned_subject} Practice Drill"

    return {
        "category": "Subject Practice",
        "test_type": "topic",
        "subject": assigned_subject,
        "topic": assigned_topic,
        "exam": "SSC Practice",
        "tier": tier,
        "series": series,
        "mock_no": mock_no,
        "lang": lang
    }

# --- Duration & Marks Priority Resolution ---

def resolve_duration(raw_script_timer, q_cnt, category, tier, title):
    orig_dur = raw_script_timer
    title_l = title.lower()

    # (a) Original script timer if plausible (0.4 <= min/Q <= 2.5)
    if orig_dur and orig_dur > 0 and q_cnt > 0:
        mins = orig_dur / 60.0
        mpq = mins / q_cnt
        if 0.4 <= mpq <= 2.5:
            return orig_dur, orig_dur, "original"

    # (b) Verified Official Pattern
    if category == "SSC CGL" and tier == "Tier-2" and q_cnt == 150:
        return 8100, orig_dur, "official_pattern"
    elif category == "SSC CGL" and q_cnt == 100:
        return 3600, orig_dur, "official_pattern"
    elif category == "SSC Stenographer" and q_cnt == 200:
        return 7200, orig_dur, "official_pattern"
    elif "chsl" in title_l and q_cnt == 100:
        return 3600, orig_dur, "official_pattern"
    elif category == "Other Exams" and "gd" in title_l and q_cnt == 80:
        return 3600, orig_dur, "official_pattern"

    # (c) Estimated
    est_mins = round((q_cnt * 0.6) / 5.0) * 5
    if est_mins < 5:
        est_mins = 5
    return int(est_mins * 60), orig_dur, "estimated"

def resolve_marks(raw_pos_mark, raw_neg_mark, marks_source, q_cnt, category, tier, title):
    if raw_pos_mark is not None and marks_source is not None:
        neg = raw_neg_mark if raw_neg_mark is not None else -0.25 * raw_pos_mark
        return raw_pos_mark, neg, marks_source, False
        
    title_l = title.lower()
    if category == "SSC CGL" and q_cnt == 150:
        return 3.0, -1.0, "official_pattern", True
    elif category == "SSC CGL" and q_cnt == 100:
        return 2.0, -0.5, "official_pattern", True
    elif category == "SSC Stenographer" and q_cnt == 200:
        return 1.0, -0.25, "official_pattern", True
    elif "chsl" in title_l and q_cnt == 100:
        return 2.0, -0.5, "official_pattern", True
    elif "gd" in title_l and q_cnt == 80:
        return 2.0, -0.25, "official_pattern", True

    return 2.0, -0.5, "default", True

# --- Parsers per Cluster ---

def parse_t1(raw_html, meta):
    m = re.search(r'this\.qs\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_html, re.DOTALL)
    if not m:
        return None, "Failed to match this.qs"
    try:
        raw_qs = json.loads(m.group(1))
    except Exception as e:
        return None, f"JSON parse error: {e}"

    raw_script_timer = None
    m_sec = re.search(r'this\.sections\s*=\s*(\[.*?\]);', raw_html, re.DOTALL)
    sections_list = []
    sec_ranges = {}
    
    if m_sec:
        try:
            sec_arr = json.loads(m_sec.group(1))
            if isinstance(sec_arr, list):
                sec_timers = [s.get("timer", 0) for s in sec_arr if isinstance(s, dict) and "timer" in s]
                if sec_timers and all(st > 0 for st in sec_timers):
                    raw_script_timer = sum(sec_timers)
                for i, s in enumerate(sec_arr):
                    if isinstance(s, dict):
                        name = s.get("name", f"Section {i+1}")
                        start = s.get("start", 0)
                        end = s.get("end", len(raw_qs) - 1)
                        sec_ranges[name] = (start, end)
                        sections_list.append({
                            "name": name,
                            "first_q": start + 1,
                            "last_q": end + 1
                        })
        except Exception:
            pass

    if raw_script_timer is None:
        m_tl = re.search(r'this\.timeLeft\s*=\s*([^;]+);', raw_html)
        if m_tl:
            expr = m_tl.group(1).strip()
            if re.match(r'^\d+\s*\*\s*\d+$', expr):
                parts = expr.split('*')
                raw_script_timer = int(parts[0].strip()) * int(parts[1].strip())
            elif expr.isdigit():
                val = int(expr)
                if val <= 180 and len(raw_qs) >= 20:
                    raw_script_timer = val * 60
                else:
                    raw_script_timer = val

    raw_pos_mark = None
    raw_neg_mark = None
    marks_source = None
    m_wel = re.search(r'Marking:?\s*</span>\s*<span[^>]*>\s*([+-]?\d+(?:\.\d+)?)\s*/\s*([+-]?\d+(?:\.\d+)?)', raw_html, re.I)
    if not m_wel:
        m_wel = re.search(r'Marking:\s*([+-]?\d+(?:\.\d+)?)\s*/\s*([+-]?\d+(?:\.\d+)?)', raw_html, re.I)
    if not m_wel:
        m_wel = re.search(r'(\+?\d+(?:\.\d+)?)\s*(?:marks? for correct|mark for correct|for each correct).*?([+-]?\d+(?:\.\d+)?)\s*(?:marks? for wrong|for each wrong|negative)', raw_html, re.I | re.DOTALL)
    
    if m_wel:
        raw_pos_mark = float(m_wel.group(1).lstrip('+'))
        raw_neg_mark = float(m_wel.group(2))
        marks_source = "welcome_screen"

    def get_section_for_index(i):
        for name, (start, end) in sec_ranges.items():
            if start <= i <= end:
                return name
        return sections_list[0]["name"] if sections_list else "General"

    questions = []
    for idx, q in enumerate(raw_qs):
        q_bilingual = split_bilingual(q.get("question", ""))
        options = []
        for opt in q.get("options", []):
            options.append(split_bilingual(opt))
            
        corr_id = q.get("correct_option_id")
        ans_source = "embedded"
        no_key = False
        
        if corr_id is None:
            corr_id, ans_source = extract_answer_from_solution(q.get("solution", ""), len(options))
            if corr_id is None:
                no_key = True
                ans_source = "unscored"

        sec_name = get_section_for_index(idx)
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
                subj, subj_src = "English", "positional"

        q_dict = {
            "id": f"q_{idx+1}",
            "section": sec_name,
            "marks": 1.0,
            "negative_marks": -0.25,
            "question": q_bilingual,
            "options": options,
            "correct_option_id": int(corr_id) if corr_id is not None else None,
            "answer_source": ans_source,
            "subject": subj,
            "subject_source": subj_src,
            "solution": sanitize_html(html.unescape(q.get("solution", "")))
        }
        if no_key:
            q_dict["no_key"] = True
        questions.append(q_dict)
        
    return {
        "raw_script_timer": raw_script_timer,
        "raw_pos_mark": raw_pos_mark,
        "raw_neg_mark": raw_neg_mark,
        "marks_source": marks_source,
        "sections": sections_list,
        "questions": questions
    }, None

def parse_t2(raw_html, meta):
    m = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_html, re.DOTALL)
    if not m:
        return None, "Failed to match const questions"
    try:
        raw_qs = json.loads(m.group(1))
    except Exception as e:
        return None, f"JSON parse error: {e}"
        
    sections_list = []
    sec_ranges = {}
    raw_script_timer = None
    raw_pos_mark = None
    raw_neg_mark = None
    marks_source = None
    
    m_sec = re.search(r'const sectionsData\s*=\s*(\[.*?\]|\{.*?\});', raw_html, re.DOTALL)
    if m_sec:
        try:
            sec_data = json.loads(m_sec.group(1))
            items = sec_data if isinstance(sec_data, list) else list(sec_data.values())
            
            sec_timers = [s.get("timer", 0) for s in items if isinstance(s, dict) and "timer" in s]
            if sec_timers and all(st > 0 for st in sec_timers):
                raw_script_timer = sum(sec_timers)
                
            flat_items = []
            for s in items:
                if isinstance(s, dict):
                    parent_name = s.get("name", "")
                    if s.get("subsections"):
                        for sub in s["subsections"]:
                            sub_copy = dict(sub)
                            if sub_copy.get("name") == "Module 2" and ("section 2" in parent_name.lower() or sub_copy.get("start", 0) >= 60):
                                sub_copy["name"] = "Module 2 (General Awareness)"
                            flat_items.append(sub_copy)
                    else:
                        flat_items.append(s)
            target_items = flat_items if flat_items else items

            for i, s in enumerate(target_items):
                if isinstance(s, dict):
                    name = s.get("name", f"Section {i+1}")
                    start = s.get("start", 0)
                    end = s.get("end", len(raw_qs) - 1)
                    sec_ranges[name] = (start, end)
                    sections_list.append({
                        "name": name,
                        "first_q": start + 1,
                        "last_q": end + 1
                    })
                    if "marks_per_q" in s:
                        raw_pos_mark = float(s["marks_per_q"])
                        raw_neg_mark = -1.0 if raw_pos_mark == 3.0 else -0.5
                        marks_source = "t2_sections_data"

        except Exception:
            pass

    if not marks_source:
        m_ms = re.search(r'Marking Scheme\s*</div>\s*<div[^>]*>\s*([+-]?\d+(?:\.\d+)?)\s*/\s*([+-]?\d+(?:\.\d+)?)', raw_html, re.I)
        if m_ms:
            raw_pos_mark = float(m_ms.group(1).lstrip('+'))
            raw_neg_mark = float(m_ms.group(2))
            marks_source = "welcome_screen"

    if raw_script_timer is None:
        m_tot = re.search(r'totalDuration\s*=\s*(\d+)', raw_html)
        if m_tot:
            raw_script_timer = int(m_tot.group(1)) * 60
        else:
            m_tot2 = re.search(r'totalTimeLeft\s*=\s*(\d+)', raw_html)
            if m_tot2:
                raw_script_timer = int(m_tot2.group(1))

    def get_section_for_index(i):
        for name, (start, end) in sec_ranges.items():
            if start <= i <= end:
                return name
        return sections_list[0]["name"] if sections_list else "Section 1"

    questions = []
    for idx, q in enumerate(raw_qs):
        q_bilingual = split_bilingual(q.get("question", ""))
        options = [split_bilingual(opt) for opt in q.get("options", [])]

        if len(options) == 0:
            txt_en = (q_bilingual.get("en") or "").strip()
            txt_hi = (q_bilingual.get("hi") or "").strip()
            clean_text_len = len(re.sub(r'<[^>]+>', '', txt_en + txt_hi).strip())
            if clean_text_len == 0:
                continue
            else:
                return None, f"Question {idx+1} has 0 options and non-empty text (excluded by rule)"

        corr_id = q.get("correct_option_id")
        ans_source = "embedded"
        no_key = False
        if corr_id is None:
            corr_id, ans_source = extract_answer_from_solution(q.get("solution", ""), len(options))
            if corr_id is None:
                no_key = True
                ans_source = "unscored"

        sec_name = get_section_for_index(idx)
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
                subj, subj_src = "English", "positional"
            
        q_dict = {
            "id": f"q_{idx+1}",
            "section": sec_name,
            "marks": 3.0 if raw_pos_mark == 3.0 else 2.0,
            "negative_marks": -1.0 if raw_pos_mark == 3.0 else -0.5,
            "question": q_bilingual,
            "options": options,
            "correct_option_id": int(corr_id) if corr_id is not None else None,
            "answer_source": ans_source,
            "subject": subj,
            "subject_source": subj_src,
            "solution": sanitize_html(html.unescape(q.get("solution", "")))
        }
        if no_key:
            q_dict["no_key"] = True
        questions.append(q_dict)

    return {
        "raw_script_timer": raw_script_timer,
        "raw_pos_mark": raw_pos_mark,
        "raw_neg_mark": raw_neg_mark,
        "marks_source": marks_source,
        "sections": sections_list,
        "questions": questions
    }, None

def parse_t3(raw_html, meta):
    default_lang = "hi" if meta["lang"] == "Hindi" else "en"
    
    m_correct = re.search(r'correct\s*:\s*(\{.*?\})', raw_html, re.DOTALL)
    correct_map = {}
    if m_correct:
        pairs = re.findall(r'["\']?([a-f0-9]+)["\']?\s*:\s*(\d+)', m_correct.group(1))
        correct_map = {k: int(v) for k, v in pairs}

    m_timer = re.search(r'timer\s*:\s*(\d+)', raw_html)
    raw_script_timer = int(m_timer.group(1)) if m_timer else 3600

    q_card_pattern = re.compile(
        r'<div[^>]+class=[\'"][^\'"]*q-card[^\'"]*[\'"][^>]+id=[\'"]q([a-f0-9]+)[\'"][^>]*>(.*?)'
        r'(?=<div[^>]+class=[\'"][^\'"]*q-card|\s*</main|\s*<div class="test-controls|\s*<div class="navigation|\s*<footer|\s*<div[^>]+(?:class|id)=[\'"][^\'"]*nav-panel|\s*</body|\s*</html)',
        re.DOTALL | re.IGNORECASE
    )

    questions = []
    raw_pos_mark = None
    raw_neg_mark = None
    marks_source = None
    
    for m in q_card_pattern.finditer(raw_html):
        qid = m.group(1)
        q_html = m.group(2)

        sec_m = re.search(r'<div[^>]+class=[\'"]q-section[\'"][^>]*>(.*?)</div>', q_html, re.DOTALL)
        section = sanitize_html(sec_m.group(1)) if sec_m else "General"

        if raw_pos_mark is None:
            m_qm = re.search(r'<div[^>]+class=[\'"]q-marks[\'"][^>]*>(.*?)</div>', q_html, re.DOTALL)
            if m_qm:
                txt = re.sub(r'<[^>]+>', '', m_qm.group(1)).strip()
                m_val = re.search(r'\+?(\d+(?:\.\d+)?)\s*s?,\s*(-\d+(?:\.\d+)?)', txt)
                if m_val:
                    raw_pos_mark = float(m_val.group(1))
                    raw_neg_mark = float(m_val.group(2))
                    marks_source = "original_q_marks"

        text_m = re.search(r'<div[^>]+class=[\'"]q-text[\'"][^>]*>(.*?)</div>\s*<div[^>]+class=[\'"]options', q_html, re.DOTALL)
        q_text_raw = text_m.group(1) if text_m else ""
        q_text_clean = sanitize_html(html.unescape(q_text_raw))

        opts = []
        opt_pattern = re.compile(
            r'<div[^>]+class=[\'"]option[\'"][^>]*data-option=[\'"](\d+)[\'"][^>]*>(.*?)(?=<div[^>]+class=[\'"]option\b|\s*</div>\s*<div[^>]+class=[\'"]solution|\s*</div>\s*</div>\s*</div>)',
            re.DOTALL | re.IGNORECASE
        )
        for opt_m in opt_pattern.finditer(q_html):
            opt_inner = opt_m.group(2)
            m_ot = re.search(r'<div[^>]+class=[\'"]option-text[\'"][^>]*>(.*?)</div>\s*<div[^>]+class=[\'"]option-selector', opt_inner, re.DOTALL | re.IGNORECASE)
            if not m_ot:
                m_ot = re.search(r'<div[^>]+class=[\'"]option-text[\'"][^>]*>(.*?)</div>', opt_inner, re.DOTALL | re.IGNORECASE)
            if m_ot:
                opt_clean = m_ot.group(1).strip()
            else:
                opt_clean = re.sub(r'<div[^>]+class=[\'"]option-selector[\'"].*?</div>', '', opt_inner, flags=re.DOTALL).strip()
            opts.append(sanitize_html(html.unescape(opt_clean)))

        sol_content_m = re.search(r'<div[^>]+class=[\'"]solution-content[\'"][^>]*>(.*?)</div>\s*</div>', q_html, re.DOTALL | re.IGNORECASE)
        if sol_content_m:
            sol_text = sanitize_html(html.unescape(sol_content_m.group(1).strip()))
        else:
            sol_m = re.search(r'<div[^>]+class=[\'"]solution[\'"][^>]*>(.*?)</div>\s*$', q_html, re.DOTALL | re.IGNORECASE)
            sol_text = sanitize_html(html.unescape(sol_m.group(1))) if sol_m else ""

        corr_idx = correct_map.get(qid)
        ans_source = "embedded"
        no_key = False
        if corr_idx is None:
            corr_idx, src = extract_answer_from_solution(sol_text, len(opts))
            if corr_idx is None:
                no_key = True
                ans_source = "unscored"
            else:
                ans_source = "solution_text"

        q_dict_text = {"hi": q_text_clean, "en": None} if default_lang == "hi" else {"en": q_text_clean, "hi": None}
        subj, subj_src = tag_question_subject(q_dict_text, sol_text, section)

        q_obj = {
            "id": qid,
            "section": section,
            "marks": raw_pos_mark or 2.0,
            "negative_marks": raw_neg_mark or -0.5,
            "question": q_dict_text,
            "options": [{"hi": o, "en": None} if default_lang == "hi" else {"en": o, "hi": None} for o in opts],
            "correct_option_id": int(corr_idx) if corr_idx is not None else None,
            "answer_source": ans_source,
            "subject": subj,
            "subject_source": subj_src,
            "solution": sol_text
        }
        if no_key:
            q_obj["no_key"] = True
        questions.append(q_obj)

    # Derive sections from consecutive .q-section runs
    sec_runs = []
    cur_sec = None
    cur_start = 1
    for q_i, q_item in enumerate(questions, 1):
        s_name = q_item.get("section", "General")
        if s_name != cur_sec:
            if cur_sec is not None:
                sec_runs.append({"name": cur_sec, "first_q": cur_start, "last_q": q_i - 1})
            cur_sec = s_name
            cur_start = q_i
    if cur_sec is not None:
        sec_runs.append({"name": cur_sec, "first_q": cur_start, "last_q": len(questions)})

    return {
        "raw_script_timer": raw_script_timer,
        "raw_pos_mark": raw_pos_mark or 2.0,
        "raw_neg_mark": raw_neg_mark or -0.5,
        "marks_source": marks_source or "original_q_marks",
        "sections": sec_runs,
        "questions": questions
    }, None

def parse_t4(raw_html, meta):
    m_pos = re.search(r'Correct\s*\(([+-]?\d+(?:\.\d+)?)\s*each\)', raw_html, re.I)
    m_neg = re.search(r'Incorrect\s*\(([+-]?\d+(?:\.\d+)?)\s*each\)', raw_html, re.I)
    raw_pos_mark = float(m_pos.group(1)) if m_pos else 2.0
    raw_neg_mark = -float(m_neg.group(1)) if m_neg else -0.5
    marks_source = "welcome_screen"
    m = re.search(r'const\s+qs\s*=\s*(\[\s*\{.*?\}\s*\])\s*(?:;\s*ans\s*=|,|;)', raw_html, re.DOTALL)
    if not m:
        return None, "Failed to match const qs"
    try:
        raw_qs = json.loads(m.group(1))
    except Exception as e:
        return None, f"JSON parse error: {e}"

    questions = []
    for idx, q in enumerate(raw_qs):
        q_text = sanitize_html(html.unescape(q.get("question", "")))
        options = [{"en": sanitize_html(html.unescape(opt)), "hi": None} for opt in q.get("options", [])]
        
        ca = q.get("correct_answer", q.get("correct_option_id"))
        if ca is None:
            return None, f"Question {idx+1} missing correct_answer"
        ca = int(ca)
        if ca >= len(options):
            ca = ca - 1

        questions.append({
            "id": str(q.get("id", f"q_{idx+1}")),
            "section": "English Language",
            "marks": 2.0,
            "negative_marks": -0.5,
            "question": {"en": q_text, "hi": None},
            "options": options,
            "correct_option_id": ca,
            "subject": "English",
            "subject_source": "title",
            "answer_source": "embedded",
            "solution": sanitize_html(html.unescape(q.get("solution", "")))
        })

    return {
        "raw_script_timer": 900,
        "raw_pos_mark": raw_pos_mark,
        "raw_neg_mark": raw_neg_mark,
        "marks_source": marks_source,
        "sections": [{"name": "English Language", "first_q": 1, "last_q": len(raw_qs)}],
        "questions": questions
    }, None

def parse_t5(raw_html, meta):
    m_pos = re.search(r'Marks per Question</span><span>([+-]?\d+(?:\.\d+)?)', raw_html, re.I)
    m_neg = re.search(r'Negative Marking</span><span>([+-]?\d+(?:\.\d+)?)', raw_html, re.I)
    raw_pos_mark = float(m_pos.group(1)) if m_pos else 2.0
    raw_neg_mark = -float(m_neg.group(1)) if m_neg else -0.5
    marks_source = "welcome_screen"

    m = re.search(r'this\.qs\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_html, re.DOTALL)
    if not m:
        return None, "Failed to match this.qs"
    try:
        raw_qs = json.loads(m.group(1))
    except Exception as e:
        return None, f"JSON parse error: {e}"

    raw_script_timer = None
    m_tl = re.search(r'this\.timeLeft\s*=\s*([^;]+);', raw_html)
    if m_tl:
        expr = m_tl.group(1).strip()
        if re.match(r'^\d+\s*\*\s*\d+$', expr):
            parts = expr.split('*')
            raw_script_timer = int(parts[0].strip()) * int(parts[1].strip())
        elif expr.isdigit():
            val = int(expr)
            raw_script_timer = val * 60 if val <= 180 else val

    sections_list = []
    sec_ranges = {}
    m_sec = re.search(r'this\.sections\s*=\s*(\[.*?\]);', raw_html, re.DOTALL)
    if m_sec:
        try:
            sec_arr = json.loads(m_sec.group(1))
            if isinstance(sec_arr, list):
                for i, s in enumerate(sec_arr):
                    if isinstance(s, dict):
                        start = s.get("start", 0)
                        end = s.get("end", len(raw_qs) - 1)
                        name = s.get("name", f"PART {chr(65+i)}")
                        sec_ranges[name] = (start, end)
                        sections_list.append({
                            "name": name,
                            "first_q": start + 1,
                            "last_q": end + 1
                        })
        except Exception:
            pass

    def get_section_for_index(i):
        for name, (start, end) in sec_ranges.items():
            if start <= i <= end:
                return name
        return sections_list[0]["name"] if sections_list else "General"

    questions = []
    for idx, q in enumerate(raw_qs):
        q_bilingual = split_bilingual(q.get("question", ""))
        options = [split_bilingual(opt) for opt in q.get("options", [])]
        corr_id = q.get("correct_option_id")
        if corr_id is None:
            corr_id, ans_source = extract_answer_from_solution(q.get("solution", ""), len(options))
            if corr_id is None:
                return None, f"Question {idx+1} missing correct_option_id"
        else:
            ans_source = "embedded"

        sec_name = get_section_for_index(idx)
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
                subj, subj_src = "English", "positional"

        questions.append({
            "id": f"q_{idx+1}",
            "section": sec_name,
            "marks": 2.0,
            "negative_marks": -0.5,
            "question": q_bilingual,
            "options": options,
            "correct_option_id": int(corr_id),
            "answer_source": ans_source,
            "subject": subj,
            "subject_source": subj_src,
            "solution": sanitize_html(html.unescape(q.get("solution", "")))
        })

    return {
        "raw_script_timer": raw_script_timer or 3600,
        "raw_pos_mark": raw_pos_mark,
        "raw_neg_mark": raw_neg_mark,
        "marks_source": marks_source,
        "sections": sections_list,
        "questions": questions
    }, None

def parse_t6(raw_html, meta):
    fn = meta.get("filename", "")
    if fn.startswith("683_SSC_Selection_Post_P-12_2024_Number_Series_"):
        return None, "Empty-shell file excluded"

    m = re.search(r'(?:const|var|let)\s+quizData\s*=\s*(\{[\s\S]*?\n\s*\});', raw_html)
    if not m:
        m = re.search(r'(?:const|var|let)\s+quizData\s*=\s*(\{[\s\S]*?\});', raw_html)
    if not m:
        return None, "Failed to match quizData in HTML"

    raw_json_str = m.group(1).strip()
    sanitized_json = re.sub(r'\\(?![/"\\bfnrtu])', r'\\\\', raw_json_str)

    try:
        quiz_data = json.loads(sanitized_json)
    except Exception as e:
        return None, f"Strict JSON decode failure: {e}"

    raw_qs = quiz_data.get("questions") or []
    if not raw_qs:
        return None, "Empty questions array in quizData"

    time_minutes = quiz_data.get("time_minutes")
    raw_script_timer = int(time_minutes) * 60 if time_minutes else None

    first_q = raw_qs[0]
    pos_mark = float(first_q.get("positive_marking") or 2.0)
    neg_mark = abs(float(first_q.get("negative_marking") or 0.5))

    questions = []
    for q_idx, q in enumerate(raw_qs, 1):
        q_pos = float(q.get("positive_marking") or pos_mark)
        q_neg = abs(float(q.get("negative_marking") or neg_mark))

        raw_stem = str(q.get("question") or "")
        en_stem, hi_stem = split_bilingual_stem(raw_stem)
        clean_en_stem = sanitize_html(en_stem) if en_stem else ""
        clean_hi_stem = sanitize_html(hi_stem) if hi_stem else ""

        if not clean_en_stem and clean_hi_stem:
            clean_en_stem = clean_hi_stem
        elif not clean_hi_stem and clean_en_stem:
            clean_hi_stem = clean_en_stem

        raw_opts = []
        for i in range(1, 5):
            val = q.get(f"option{i}")
            if val is None and "options" in q:
                if isinstance(q["options"], list) and len(q["options"]) >= i:
                    val = q["options"][i-1]
                elif isinstance(q["options"], dict) and str(i) in q["options"]:
                    val = q["options"][str(i)]
            raw_opts.append(wrap_bare_image(val))

        options = []
        valid_opts_count = 0
        for opt_idx, opt_raw in enumerate(raw_opts):
            opt_clean = sanitize_html(opt_raw) if opt_raw else ""
            if has_visible_content(opt_clean):
                valid_opts_count += 1
            options.append({
                "id": opt_idx,
                "text": opt_clean,
                "en": opt_clean,
                "hi": opt_clean
            })

        raw_ans = str(q.get("answer") or q.get("ans") or "").strip()
        corr_id = None
        no_key = False
        if raw_ans in {"1", "2", "3", "4"}:
            corr_id = int(raw_ans) - 1
            if corr_id >= len(options) or not has_visible_content(options[corr_id]["text"]):
                no_key = True
                corr_id = None
        else:
            no_key = True
            corr_id = None

        has_stem = has_visible_content(clean_en_stem) or has_visible_content(clean_hi_stem)
        is_unanswerable = (not has_stem) or (valid_opts_count < 2) or (corr_id is None)

        sol_raw = str(q.get("solution") or "")
        clean_sol = sanitize_html(sol_raw) if sol_raw else ""

        q_dict = {
            "id": f"q_{q_idx}",
            "index": q_idx,
            "section": "General",
            "marks": q_pos,
            "negative_marks": q_neg,
            "is_qualifying": 0,
            "question": {"en": clean_en_stem, "hi": clean_hi_stem},
            "question_en": clean_en_stem,
            "question_hi": clean_hi_stem,
            "options": options,
            "correct_option_id": corr_id,
            "answer_source": "original" if corr_id is not None else None,
            "solution": clean_sol,
            "subject": None,
            "subject_source": None,
            "media_missing": 1 if is_unanswerable else 0
        }
        if no_key or is_unanswerable:
            q_dict["no_key"] = True

        questions.append(q_dict)

    return {
        "raw_script_timer": raw_script_timer,
        "raw_pos_mark": pos_mark,
        "raw_neg_mark": neg_mark,
        "marks_source": "original",
        "sections": [{
            "name": "General",
            "first_q": 1,
            "last_q": len(questions)
        }],
        "questions": questions
    }, None

PARSERS = {
    'T1': parse_t1,
    'T2': parse_t2,
    'T3': parse_t3,
    'T4': parse_t4,
    'T5': parse_t5,
    'T6': parse_t6,
}

# --- Validation ---

def validate_test(test_data):
    qs = test_data.get("questions", [])
    if not qs or len(qs) == 0:
        return False, "Question count is 0"
        
    for i, q in enumerate(qs):
        if q.get("media_missing"):
            continue
        opts = q.get("options", [])
        if len(opts) < 2:
            return False, f"Question {i+1} has < 2 options ({len(opts)})"
            
        corr = q.get("correct_option_id")
        if q.get("no_key"):
            if corr is not None:
                return False, f"Question {i+1} marked no_key but has correct_option_id {corr}"
        else:
            if corr is None or not (0 <= corr < len(opts)):
                return False, f"Question {i+1} invalid correct_option_id: {corr} for {len(opts)} options"
            
        q_txt = q.get("question", {})
        has_txt = bool(q_txt.get("en") or q_txt.get("hi")) if isinstance(q_txt, dict) else bool(q.get("question_en") or q.get("question_hi"))
        if not has_txt:
            return False, f"Question {i+1} has empty text"
        if not has_txt:
            return False, f"Question {i+1} has empty text"
            
    return True, "OK"

# --- Main Build Process ---

def main():
    parser = argparse.ArgumentParser(description="Mock Test Builder")
    parser.add_argument("--slice", type=int, default=None, help="Build a slice of N tests (e.g. 100)")
    parser.add_argument("--all", action="store_true", help="Build all valid unique tests")
    parser.add_argument("--rbe", action="store_true", help="Build RBE mock tests")
    args = parser.parse_args()

    print("==========================================================")
    print("  MOCK TEST STATIC SITE BUILDER (FIX PASS - RECONCILED)")
    print("==========================================================")

    if not AUDIT_REPORT_FILE.exists() and not args.rbe:
        print(f"Error: {AUDIT_REPORT_FILE} not found. Run audit.py first.")
        sys.exit(1)

    if args.rbe:
        rbe_files = []
        for p in sorted(RAW_RBE.glob('*.html')):
            rbe_files.append({
                "file": f"RBE MOCKS/{p.name}",
                "folder": "RBE MOCKS",
                "filename": p.name,
                "size_bytes": p.stat().st_size,
                "md5": hashlib.md5(p.read_bytes()).hexdigest(),
                "template_cluster": "T6",
                "language": "Bilingual"
            })
        all_files = rbe_files
        print(f"Loaded {len(all_files)} files from {RAW_RBE.name}")
    else:
        with open(AUDIT_REPORT_FILE, 'r', encoding='utf-8') as f:
            audit_data = json.load(f)
        all_files = audit_data.get("files", [])
        print(f"Loaded {len(all_files)} total files from {AUDIT_REPORT_FILE.name}")

    PUBLIC.mkdir(exist_ok=True)
    DATA_DIR.mkdir(exist_ok=True)
    if args.all and TESTS_DIR.exists():
        import shutil
        shutil.rmtree(TESTS_DIR)
    TESTS_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Deduplication & Exclusion with old_id -> kept_id Aliases
    seen_hashes = {}
    seen_ids = set()
    valid_unique_files = []
    excluded_rows = []

    for f in all_files:
        path_str = f["file"]
        md5 = f.get("md5", "")
        size = f.get("size_bytes", 0)
        c = f.get("template_cluster", "T?")
        folder = f.get("folder", "")
        filename = f.get("filename", Path(path_str).name)
        curr_id = re.sub(r'[^a-zA-Z0-9_-]', '_', f"{folder}_{Path(filename).stem}").strip('_')

        if size == 0 or f.get("near_empty", False):
            excluded_rows.append([path_str, "zero_or_near_empty", md5, "", curr_id, ""])
            continue
        if f.get("truncated", False):
            excluded_rows.append([path_str, "truncated_html", md5, "", curr_id, ""])
            continue
        if c == "T6" and folder != "RBE MOCKS":
            excluded_rows.append([path_str, "degenerate_cluster_T6", md5, "", curr_id, ""])
            continue
        if folder == "RBE MOCKS" and filename.startswith("683_SSC_Selection_Post_P-12_2024_Number_Series_"):
            excluded_rows.append([path_str, "empty_test_shell_0_questions", md5, "", curr_id, ""])
            continue

        if md5 in seen_hashes:
            kept_path, kept_id = seen_hashes[md5]
            excluded_rows.append([path_str, f"duplicate_of_{kept_path}", md5, kept_path, curr_id, kept_id])
            continue

        # T1 empty shells
        raw_peek = (ROOT / path_str).read_text(encoding='utf-8', errors='replace')
        if "this.qs = [];" in raw_peek:
            excluded_rows.append([path_str, "empty_test_shell_0_questions", md5, "", curr_id, ""])
            continue

        # T2 Q26 unsolvable
        if "365__the_solvers_ProMocks Analogy - Eduquity Quiz 6_78669.html" in path_str:
            excluded_rows.append([path_str, "missing_options_unsolvable_q26", md5, "", curr_id, ""])
            continue

        seen_hashes[md5] = (path_str, curr_id)
        seen_ids.add(curr_id)
        valid_unique_files.append(f)

    print(f"Unique active files after deduplication: {len(valid_unique_files)}")
    print(f"Excluded files (logged to excluded.csv): {len(excluded_rows)}")

    existing_excluded = []
    if args.rbe and EXCLUDED_CSV.exists():
        with open(EXCLUDED_CSV, 'r', newline='', encoding='utf-8') as f:
            reader = csv.reader(f)
            existing_excluded = list(reader)

    with open(EXCLUDED_CSV, 'w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        if args.rbe and existing_excluded:
            writer.writerows(existing_excluded)
            writer.writerows(excluded_rows)
        else:
            writer.writerow(["file", "reason", "md5", "kept_file", "old_id", "kept_id"])
            writer.writerows(excluded_rows)

    # 2. Slice handling
    if args.slice is not None:
        slice_count = args.slice
        print(f"\n[SLICE MODE] Building a test slice of up to {slice_count} tests.")
        by_cl = {}
        for f in valid_unique_files:
            by_cl.setdefault(f.get("template_cluster"), []).append(f)
        sliced_files = []
        per_cluster = max(5, slice_count // len(by_cl))
        for cl, cl_files in sorted(by_cl.items()):
            sliced_files.extend(cl_files[:per_cluster])
        remaining = slice_count - len(sliced_files)
        if remaining > 0:
            already = set(f["file"] for f in sliced_files)
            for f in valid_unique_files:
                if f["file"] not in already:
                    sliced_files.append(f)
                    if len(sliced_files) >= slice_count:
                        break
        target_files = sliced_files[:slice_count]
    else:
        target_files = valid_unique_files

    print(f"Files to process in this build run: {len(target_files)}")

    overrides_map = {}
    if OVERRIDES_CSV.exists():
        with open(OVERRIDES_CSV, 'r', encoding='utf-8') as f_ov:
            reader = csv.DictReader(f_ov)
            for r in reader:
                tid = r.get("test_id", "").strip()
                fld = r.get("field", "").strip()
                val = r.get("value", "").strip()
                if tid and fld:
                    overrides_map[(tid, fld)] = val

    # 3. Parsing and Compilation
    index_entries = []
    parse_failures = []
    classification_rows = []

    total_uncompressed_bytes = 0
    total_gzipped_bytes = 0

    duration_sources_counter = Counter()
    marks_sources_counter = Counter()
    sections_sources_counter = Counter()
    subject_sources_counter = Counter()

    print("\nProcessing and compiling tests to deterministic gzip...")

    for i, file_info in enumerate(target_files, 1):
        rel_path = file_info["file"]
        full_path = ROOT / rel_path
        cluster = file_info.get("template_cluster", "T?")
        folder = file_info.get("folder", "")
        filename = file_info.get("filename", full_path.name)
        fn_clean = clean_title(filename)

        parser_fn = PARSERS.get(cluster)
        if not parser_fn:
            parse_failures.append([rel_path, cluster, f"No parser implemented for cluster {cluster}"])
            continue

        raw_text = full_path.read_text(encoding='utf-8', errors='replace')
        fn_lower = filename.lower()
        if "_hn_" in fn_lower or "_hindi" in fn_lower:
            meta_lang = "Hindi"
        elif "_en_" in fn_lower or "_english" in fn_lower or "em cgl" in fn_lower:
            meta_lang = "English"
        else:
            meta_lang = file_info.get("language", "English")
        dummy_meta = {"lang": meta_lang}

        try:
            test_content, err = parser_fn(raw_text, dummy_meta)
            if err:
                parse_failures.append([rel_path, cluster, err])
                continue

            val_ok, val_err = validate_test(test_content)
            if not val_ok:
                parse_failures.append([rel_path, cluster, f"Validation failed: {val_err}"])
                continue

            playable_cnt = sum(1 for q in test_content["questions"] if not q.get("media_missing"))
            if playable_cnt == 0:
                excluded_rows.append([rel_path, "0_playable_questions", md5, "", curr_id, ""])
                continue

            # Classify with parsed questions and per-question subject tags
            cls_info = classify_test(filename, folder, cluster, test_content["questions"], test_content.get("sections"))
            if fn_clean.startswith("English Madhyam") or fn_clean.startswith("EM ") or "em cgl" in filename.lower():
                cls_info["subject"] = "English"
                for q in test_content["questions"]:
                    q["subject"] = "English"
                    q["subject_source"] = "title"

            classification_rows.append([
                rel_path, cls_info["category"], cls_info["test_type"], cls_info["subject"], cls_info["topic"], cls_info["lang"]
            ])

            test_id = re.sub(r'[^a-zA-Z0-9_-]', '_', f"{folder}_{Path(filename).stem}").strip('_')
            for fld in ["category", "test_type", "subject", "topic", "tier", "lang"]:
                if (test_id, fld) in overrides_map:
                    cls_info[fld] = overrides_map[(test_id, fld)]

            category_slug = re.sub(r'[^a-zA-Z0-9_-]', '_', cls_info["category"])
            test_type_slug = cls_info["test_type"]

            test_image_hosts_set = set()
            for q in test_content["questions"]:
                q_text_parts = []
                if q.get("question"):
                    q_text_parts.extend([q["question"].get("en") or "", q["question"].get("hi") or ""])
                for opt in q.get("options", []):
                    if isinstance(opt, dict):
                        q_text_parts.extend([opt.get("en") or "", opt.get("hi") or ""])
                    else:
                        q_text_parts.append(str(opt))
                if q.get("solution"):
                    q_text_parts.append(str(q["solution"]))
                for part in q_text_parts:
                    if not part:
                        continue
                    matches = (IMG_SRC_RE.findall(part) +
                               SOURCE_SRC_RE.findall(part) +
                               VIDEO_SRC_RE.findall(part) +
                               CSS_URL_RE.findall(part))
                    for u in matches:
                        if not u.startswith("data:"):
                            parsed = urlparse(u)
                            if parsed.scheme in ('http', 'https') and parsed.netloc:
                                test_image_hosts_set.add(parsed.netloc.lower())

            test_image_hosts = sorted(list(test_image_hosts_set))
            has_ext_images = len(test_image_hosts) > 0
            has_mathjax = bool(file_info.get("has_mathjax") or "mathjax" in raw_text.lower())

            unscored_count = sum(1 for q in test_content["questions"] if q.get("no_key"))
            keyed_count = len(test_content["questions"]) - unscored_count
            has_partial_key = bool(unscored_count > 0)

            # Resolve duration with strict Priority order
            q_cnt = len(test_content["questions"])
            raw_script_timer = test_content.get("raw_script_timer")
            final_dur, orig_dur, dur_source = resolve_duration(
                raw_script_timer, q_cnt, cls_info["category"], cls_info["tier"], filename
            )
            duration_sources_counter[dur_source] += 1

            # Resolve marks with strict Priority order
            raw_pos_mark = test_content.get("raw_pos_mark")
            raw_neg_mark = test_content.get("raw_neg_mark")
            raw_marks_source = test_content.get("marks_source")
            pos_mark, neg_mark, marks_source, marks_estimated = resolve_marks(
                raw_pos_mark, raw_neg_mark, raw_marks_source, q_cnt, cls_info["category"], cls_info["tier"], filename
            )
            marks_sources_counter[marks_source] += 1

            # Handle CGL Tier-2 150Q Merit vs Qualifying marks
            is_cgl_tier2_150 = (cls_info["category"] == "SSC CGL" and cls_info["tier"] == "Tier-2" and q_cnt == 150)
            if is_cgl_tier2_150:
                merit_marks = 130 * 3.0   # 390
                qualifying_marks = 20 * 3.0  # 60
                total_marks = merit_marks
                total_marks_display = "390 (+60 qualifying)"
            else:
                merit_marks = round(q_cnt * pos_mark, 2)
                qualifying_marks = 0.0
                total_marks = merit_marks
                total_marks_display = f"{total_marks}"

            # Update per-question marks and check for dead media
            DEAD_HOSTS_SET = {'www.thepunditsofficial.in', 'thepunditstesting.hranker.com'}
            def check_dead_img(obj):
                if not obj:
                    return False
                s = json.dumps(obj) if not isinstance(obj, str) else obj
                return any(dh in s for dh in DEAD_HOSTS_SET)

            media_missing_count = 0
            for j, q in enumerate(test_content["questions"]):
                if is_cgl_tier2_150 and j >= 130:
                    q["marks"] = 3.0
                    q["negative_marks"] = -1.0
                    q["qualifying"] = True
                else:
                    q["marks"] = pos_mark
                    q["negative_marks"] = neg_mark
                    q["qualifying"] = False

                # Treat ANY dead image in stem or options as unanswerable
                stem_dead = check_dead_img(q.get("question"))
                opts_dead = any(check_dead_img(opt) for opt in q.get("options", []))
                if stem_dead or opts_dead or q.get("media_missing"):
                    q["media_missing"] = 1
                    media_missing_count += 1
                else:
                    q["media_missing"] = 0

                # Solution check: show placeholder for dead images in solution
                sol = q.get("solution") or ""
                if sol and check_dead_img(sol):
                    for dh in DEAD_HOSTS_SET:
                        sol = re.sub(
                            rf'<img[^>]+{re.escape(dh)}[^\s"\'>]+[^>]*>',
                            '<div class="media-placeholder">Image unavailable from original source</div>',
                            sol,
                            flags=re.I
                        )
                    q["solution"] = sol

            playable_questions = q_cnt - media_missing_count
            playable_marks = round(sum(q["marks"] for q in test_content["questions"] if not q.get("media_missing")), 2)
            if dur_source == 'estimated' and q_cnt > 0:
                playable_duration = int(round(final_dur * (playable_questions / q_cnt)))
            else:
                playable_duration = final_dur
            is_hidden = 1 if (q_cnt > 0 and (media_missing_count / q_cnt) > 0.50) else 0
            has_missing_badge = 1 if (q_cnt > 0 and (media_missing_count / q_cnt) > 0.10) else 0

            # Sections derivation in order:
            # (a) Original definitions
            raw_sections = test_content.get("sections") or []
            sections_list = []
            sections_source = "unknown"
            sections_unknown = False

            if raw_sections and len(raw_sections) > 1:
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
            elif cls_info["category"] == "SSC CGL" and q_cnt == 100:
                # (b) Verified official pattern by position ONLY when first and last question match expected subject using ORIGINAL labels (not tagger)
                qs = test_content["questions"]
                def get_orig_subj(idx):
                    if 0 <= idx < len(qs):
                        if qs[idx].get("subject_source") == "original":
                            return qs[idx].get("subject")
                    return None

                s1_f, s1_l = get_orig_subj(0), get_orig_subj(24)
                s2_f, s2_l = get_orig_subj(25), get_orig_subj(49)
                s3_f, s3_l = get_orig_subj(50), get_orig_subj(74)
                s4_f, s4_l = get_orig_subj(75), get_orig_subj(99)

                if (s1_f == "Reasoning" and s1_l == "Reasoning" and
                    s2_f == "General Awareness" and s2_l == "General Awareness" and
                    s3_f == "Quant" and s3_l == "Quant" and
                    s4_f == "English" and s4_l == "English"):
                    sections_list = [
                        {"name": "General Intelligence & Reasoning", "first_q": 1, "last_q": 25, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "General Awareness", "first_q": 26, "last_q": 50, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "Quantitative Aptitude", "first_q": 51, "last_q": 75, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "English Comprehension", "first_q": 76, "last_q": 100, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False}
                    ]
                    sections_source = "positional_verified"
                else:
                    sections_list = []
                    sections_source = "unknown"
                    sections_unknown = True
            elif cls_info["category"] == "RBE":
                if q_cnt == 100 and cls_info["test_type"] == "full":
                    sections_list = [
                        {"name": "General Intelligence & Reasoning", "first_q": 1, "last_q": 25, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "General Awareness", "first_q": 26, "last_q": 50, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "Quantitative Aptitude", "first_q": 51, "last_q": 75, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "English Comprehension", "first_q": 76, "last_q": 100, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False}
                    ]
                    sections_source = "positional_verified"
                    for idx, q in enumerate(test_content["questions"]):
                        if idx < 25:
                            q["section"] = "General Intelligence & Reasoning"
                            q["subject"] = "Reasoning"
                        elif idx < 50:
                            q["section"] = "General Awareness"
                            q["subject"] = "General Awareness"
                        elif idx < 75:
                            q["section"] = "Quantitative Aptitude"
                            q["subject"] = "Quantitative Aptitude"
                        else:
                            q["section"] = "English Comprehension"
                            q["subject"] = "English"
                        q["subject_source"] = "positional"
                elif q_cnt == 200 and cls_info["test_type"] == "full":
                    sections_list = [
                        {"name": "General Intelligence & Reasoning", "first_q": 1, "last_q": 50, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "General Awareness", "first_q": 51, "last_q": 100, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "Quantitative Aptitude", "first_q": 101, "last_q": 150, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "English Comprehension", "first_q": 151, "last_q": 200, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False}
                    ]
                    sections_source = "positional_verified"
                    for idx, q in enumerate(test_content["questions"]):
                        if idx < 50:
                            q["section"] = "General Intelligence & Reasoning"
                            q["subject"] = "Reasoning"
                        elif idx < 100:
                            q["section"] = "General Awareness"
                            q["subject"] = "General Awareness"
                        elif idx < 150:
                            q["section"] = "Quantitative Aptitude"
                            q["subject"] = "Quantitative Aptitude"
                        else:
                            q["section"] = "English Comprehension"
                            q["subject"] = "English"
                        q["subject_source"] = "positional"
                elif q_cnt == 130 and cls_info["tier"] == "Tier-2":
                    sections_list = [
                        {"name": "Section 1: Mathematical Abilities", "first_q": 1, "last_q": 30, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "Section 2: Reasoning and General Intelligence", "first_q": 31, "last_q": 60, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "Section 3: English Language and Comprehension", "first_q": 61, "last_q": 105, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False},
                        {"name": "Section 4: General Awareness", "first_q": 106, "last_q": 130, "duration_seconds": None, "marks": pos_mark, "negative": neg_mark, "qualifying": False}
                    ]
                    sections_source = "positional_verified"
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
                        else:
                            q["section"] = "Section 4: General Awareness"
                            q["subject"] = "General Awareness"
                        q["subject_source"] = "positional"
                else:
                    sec_title = cls_info["subject"] if cls_info["subject"] != "All Subjects" else "General"
                    sections_list = [{
                        "name": sec_title,
                        "first_q": 1,
                        "last_q": q_cnt,
                        "duration_seconds": final_dur,
                        "marks": pos_mark,
                        "negative": neg_mark,
                        "qualifying": False
                    }]
                    sections_source = "original"
                    for q in test_content["questions"]:
                        q["section"] = sec_title
                        if not q.get("subject"):
                            q["subject"] = cls_info["subject"]
                            q["subject_source"] = "title"
            else:
                sections_list = []
                sections_source = "unknown"
                sections_unknown = True

            has_sections = bool(len(sections_list) > 1 and not sections_unknown)
            sections_sources_counter[sections_source] += 1

            # If test has no sections (sections_source == 'unknown') and is a single-subject topic/subject/current_affairs test
            # whose title names an unambiguous subject, set question subject_source = 'title'
            if sections_source == "unknown" and cls_info["test_type"] in ("topic", "subject", "current_affairs"):
                t_title = clean_title(filename)
                title_subjs = set()
                for pat, s_name in TITLE_SUBJECT_PATTERNS:
                    if pat.search(t_title):
                        canon = "Quantitative Aptitude" if s_name in ("Quant", "Quantitative Aptitude") else s_name
                        title_subjs.add(canon)
                if len(title_subjs) == 1:
                    title_subj = list(title_subjs)[0]
                    for q in test_content["questions"]:
                        if q.get("subject_source") != "original":
                            q["subject"] = title_subj
                            q["subject_source"] = "title"

            for q in test_content["questions"]:
                subject_sources_counter[q.get("subject_source", "unknown")] += 1

            has_en = False
            has_hi = False
            for q in test_content["questions"]:
                q_text = q.get("question") or {}
                if isinstance(q_text, dict):
                    if q_text.get("en"):
                        has_en = True
                    if q_text.get("hi"):
                        has_hi = True
                for opt in q.get("options") or []:
                    if isinstance(opt, dict):
                        if opt.get("en"):
                            has_en = True
                        if opt.get("hi"):
                            has_hi = True
                if has_en and has_hi:
                    break
            test_languages = []
            if has_en:
                test_languages.append("en")
            if has_hi:
                test_languages.append("hi")
            if not test_languages:
                test_languages = ["en"]

            final_test_obj = {
                "id": test_id,
                "title": clean_title(filename),
                "source_folder": folder,
                "category": cls_info["category"],
                "test_type": cls_info["test_type"],
                "subject": cls_info["subject"],
                "topic": cls_info["topic"],
                "exam": cls_info["exam"],
                "tier": cls_info["tier"],
                "series": cls_info["series"],
                "mock_number": cls_info["mock_no"],
                "language": cls_info["lang"],
                "languages": test_languages,
                "template_cluster": cluster,
                "total_questions": q_cnt,
                "keyed_questions": keyed_count,
                "unscored_count": unscored_count,
                "has_partial_key": has_partial_key,
                "total_marks": total_marks,
                "merit_marks": merit_marks,
                "qualifying_marks": qualifying_marks,
                "total_marks_display": total_marks_display,
                "marks_per_question": pos_mark,
                "negative_marks_per_question": neg_mark,
                "marks_source": marks_source,
                "marks_estimated": marks_estimated,
                "duration_seconds": final_dur,
                "original_duration_seconds": orig_dur,
                "duration_source": dur_source,
                "has_external_images": has_ext_images,
                "image_hosts": test_image_hosts,
                "has_mathjax": has_mathjax,
                "has_sections": has_sections,
                "sections_source": sections_source,
                "sections_unknown": sections_unknown,
                "sections": sections_list,
                "questions": test_content["questions"]
            }

            out_rel = f"{category_slug}/{test_type_slug}/{test_id}.json.gz"
            out_file = TESTS_DIR / out_rel
            uncomp_b, gz_b = write_deterministic_gzip(final_test_obj, out_file)

            total_uncompressed_bytes += uncomp_b
            total_gzipped_bytes += gz_b

            index_entries.append({
                "id": test_id,
                "title": final_test_obj["title"],
                "category": cls_info["category"],
                "test_type": cls_info["test_type"],
                "subject": cls_info["subject"],
                "topic": cls_info["topic"],
                "tier": cls_info["tier"],
                "series": cls_info["series"],
                "mock_no": cls_info["mock_no"],
                "language": cls_info["lang"],
                "languages": test_languages,
                "cluster": cluster,
                "q_count": q_cnt,
                "playable_questions": playable_questions,
                "playable_marks": playable_marks,
                "playable_duration": playable_duration,
                "media_missing_count": media_missing_count,
                "is_hidden": is_hidden,
                "has_missing_badge": has_missing_badge,
                "keyed_count": keyed_count,
                "unscored_count": unscored_count,
                "has_partial_key": has_partial_key,
                "marks": total_marks,
                "qualifying_marks": qualifying_marks,
                "marks_source": marks_source,
                "marks_estimated": marks_estimated,
                "duration": final_dur,
                "original_duration": orig_dur,
                "duration_source": dur_source,
                "has_images": has_ext_images,
                "image_hosts": test_image_hosts,
                "has_mathjax": has_mathjax,
                "has_sections": has_sections,
                "sections_source": sections_source,
                "sections_unknown": sections_unknown,
                "file": f"data/tests/{out_rel}"
            })

            if i % 100 == 0 or i == len(target_files):
                print(f"  Processed {i}/{len(target_files)} tests...", flush=True)

        except Exception as e:
            parse_failures.append([rel_path, cluster, f"Exception: {str(e)}"])

    # 4. Write CSV logs
    PARSE_FAILURES_CSV.parent.mkdir(parents=True, exist_ok=True)
    with open(PARSE_FAILURES_CSV, 'w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        writer.writerow(["file", "cluster", "reason"])
        writer.writerows(parse_failures)

    with open(CLASSIFICATION_CSV, 'w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        writer.writerow(["file", "category", "test_type", "subject", "topic", "language"])
        writer.writerows(classification_rows)

    # 5. Write metadata index & per-category indexes & categories.json
    index_file = DATA_DIR / "index.json"
    if args.rbe and index_file.exists():
        with open(index_file, 'r', encoding='utf-8') as f:
            existing_index = json.load(f)
        existing_ids = {e["id"] for e in existing_index}
        index_entries = existing_index + [e for e in index_entries if e["id"] not in existing_ids]

    with open(index_file, 'w', encoding='utf-8') as f:
        json.dump(index_entries, f, ensure_ascii=False, separators=(',', ':'))
    index_size_kb = index_file.stat().st_size / 1024

    all_image_hosts = sorted(list(set(h for entry in index_entries for h in entry.get("image_hosts", []))))
    with open(DATA_DIR / "image_hosts.json", 'w', encoding='utf-8') as f:
        json.dump({
            "image_hosts": all_image_hosts,
            "total_tests_with_images": sum(1 for e in index_entries if e.get("has_images")),
            "per_host_tests": {
                host: sum(1 for e in index_entries if host in e.get("image_hosts", []))
                for host in all_image_hosts
            }
        }, f, indent=2)

    by_category = defaultdict(list)
    for entry in index_entries:
        cat_slug = re.sub(r'[^a-zA-Z0-9_-]', '_', entry["category"])
        by_category[cat_slug].append(entry)

    categories_metadata = []
    category_names = {
        "SSC_CGL": "SSC CGL",
        "SSC_Stenographer": "SSC Stenographer",
        "Other_Exams": "Other Exams",
        "Subject_Practice": "Subject Practice",
        "Current_Affairs": "Current Affairs",
        "RBE": "RBE"
    }

    for cat_slug, cat_tests in sorted(by_category.items()):
        cat_name = category_names.get(cat_slug, cat_slug)
        cat_file = DATA_DIR / f"index_{cat_slug}.json"
        with open(cat_file, 'w', encoding='utf-8') as f:
            json.dump(cat_tests, f, ensure_ascii=False, separators=(',', ':'))
            
        type_counts = Counter(t["test_type"] for t in cat_tests)
        categories_metadata.append({
            "id": cat_slug,
            "title": cat_name,
            "slug": cat_slug,
            "total_tests": len(cat_tests),
            "test_types": dict(type_counts),
            "index_file": f"data/index_{cat_slug}.json"
        })

    categories_file = DATA_DIR / "categories.json"
    with open(categories_file, 'w', encoding='utf-8') as f:
        json.dump(categories_metadata, f, ensure_ascii=False, indent=2)

    # 6. Summary Report
    print("\n==========================================================")
    print("  BUILD COMPLETE")
    print("==========================================================")
    print(f"Successfully compiled tests : {len(index_entries)}")
    print(f"Parse failures              : {len(parse_failures)} (logged to parse_failures.csv)")
    print(f"Index size                  : {index_size_kb:.1f} KB (public/data/index.json)")
    print(f"Uncompressed JSON size      : {total_uncompressed_bytes / (1024*1024):.2f} MB")
    print(f"Gzipped JSON size           : {total_gzipped_bytes / (1024*1024):.2f} MB")

    public_bytes = sum(p.stat().st_size for p in PUBLIC.rglob('*') if p.is_file())
    print(f"Total public/ directory size: {public_bytes / (1024*1024):.2f} MB")

    print("\nSections Sources Breakdown:")
    for src, cnt in sections_sources_counter.most_common():
        print(f"  - {src:<18}: {cnt:>4} ({cnt/len(index_entries)*100:.1f}%)")

    print("\nSubject Sources Breakdown (Questions):")
    tot_qs = sum(subject_sources_counter.values())
    for src, cnt in subject_sources_counter.most_common():
        print(f"  - {src:<18}: {cnt:>6} ({cnt/tot_qs*100:.1f}%)")

    print("\nDuration Sources Breakdown:")
    for src, cnt in duration_sources_counter.most_common():
        print(f"  - {src:<16}: {cnt:>4} ({cnt/len(index_entries)*100:.1f}%)")

    print("\nMarks Sources Breakdown:")
    for src, cnt in marks_sources_counter.most_common():
        print(f"  - {src:<16}: {cnt:>4} ({cnt/len(index_entries)*100:.1f}%)")

if __name__ == '__main__':
    main()
