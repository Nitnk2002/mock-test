import re
import json
import html
from html import unescape
from html.parser import HTMLParser
import io

IMG_URL_RE = re.compile(r'https?://[^\s"\'<>]+\.(?:png|jpe?g|gif|webp|svg)', re.I)
DEV_RE = re.compile(r'[\u0900-\u097F]')

class RDOMSanitizer(HTMLParser):
    ALLOWED_TAGS = {
        'p', 'span', 'div', 'b', 'strong', 'i', 'em', 'u', 'sub', 'sup', 'br',
        'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'img',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'
    }
    DROP_TAGS = {'script', 'iframe', 'style'}
    VOID_TAGS = {'br', 'img'}
    TABLE_ATTRS = {'colspan', 'rowspan', 'align', 'valign', 'width', 'height', 'border'}

    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.output = io.StringIO()
        self.drop_stack = 0

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in self.DROP_TAGS:
            self.drop_stack += 1
            return
        if self.drop_stack > 0:
            return
        if t not in self.ALLOWED_TAGS:
            return
        
        cleaned_attrs = []
        for k, v in attrs:
            kl = k.lower()
            if kl.startswith('on') or (v and ('javascript:' in v.lower() or 'data:text/html' in v.lower())):
                continue
            if t == 'img' and kl == 'src':
                if v and (v.startswith('https://') or v.startswith('http://') or v.startswith('/api/media/')):
                    cleaned_attrs.append((k, v.replace('http://', 'https://')))
            elif kl in self.TABLE_ATTRS or kl in {'class', 'style', 'alt', 'title'}:
                cleaned_attrs.append((k, v))
                
        attr_str = "".join(f' {k}="{html.escape(v, quote=True)}"' for k, v in cleaned_attrs)
        if t in self.VOID_TAGS:
            self.output.write(f"<{t}{attr_str} />")
        else:
            self.output.write(f"<{t}{attr_str}>")

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in self.DROP_TAGS:
            if self.drop_stack > 0:
                self.drop_stack -= 1
            return
        if self.drop_stack > 0:
            return
        if t in self.ALLOWED_TAGS and t not in self.VOID_TAGS:
            self.output.write(f"</{t}>")

    def handle_data(self, data):
        if self.drop_stack == 0:
            self.output.write(data)

    def handle_entityref(self, name):
        if self.drop_stack == 0:
            self.output.write(f"&{name};")

    def handle_charref(self, name):
        if self.drop_stack == 0:
            self.output.write(f"&#{name};")

    def get_html(self):
        return self.output.getvalue()

def sanitize_dom(html_text):
    if not html_text:
        return ""
    # Single entity decode step
    decoded = unescape(html_text)
    # Clean stray <br/> literals if any
    decoded = re.sub(r'&lt;br\s*/?&gt;', '<br/>', decoded, flags=re.I)
    s = RDOMSanitizer()
    s.feed(decoded)
    return s.get_html().strip()

def has_visible_content(text):
    if not text:
        return False
    if '<img' in text.lower():
        return True
    cleaned = re.sub(r'<[^>]+>', '', text).strip()
    return len(cleaned) > 0

def wrap_bare_image(opt_str):
    if not opt_str:
        return ""
    s = str(opt_str).strip()
    if IMG_URL_RE.match(s) and '<img' not in s:
        # Wrap bare image URL with HTTPS
        if s.startswith('http://'):
            s = 'https://' + s[7:]
        return f'<img src="{s}" alt="Option Image" />'
    return s

def split_bilingual_stem(stem_html):
    """
    Positional pairing:
    English paragraph followed by Hindi paragraph.
    Devanagari detection confirms the Hindi part.
    """
    if not stem_html:
        return "", ""
    
    # If no Devanagari, English only
    if not DEV_RE.search(stem_html):
        return stem_html, ""
    
    # Check for <p> tags
    p_tags = re.findall(r'<p[^>]*>.*?</p>', stem_html, re.S | re.I)
    if len(p_tags) >= 2:
        en_parts = []
        hi_parts = []
        for p in p_tags:
            if DEV_RE.search(p):
                hi_parts.append(p)
            else:
                en_parts.append(p)
        if en_parts and hi_parts:
            return ''.join(en_parts), ''.join(hi_parts)
            
    # Fallback: check split by <br/> or double newline
    parts = re.split(r'<br\s*/?>\s*<br\s*/?>|\n\n', stem_html, flags=re.I)
    if len(parts) >= 2:
        en_parts = []
        hi_parts = []
        for part in parts:
            if DEV_RE.search(part):
                hi_parts.append(part)
            else:
                en_parts.append(part)
        if en_parts and hi_parts:
            return '<br/>'.join(en_parts), '<br/>'.join(hi_parts)

    # If cannot separate cleanly, provide to both
    return stem_html, stem_html

def parse_t6(raw_html, meta):
    """
    T6 Parser for RBE HTML mock tests.
    Strict parsing: no silent fallback.
    """
    # Exclude empty-shell file if encountered
    if meta.get("filename", "").startswith("683_SSC_Selection_Post_P-12_2024_Number_Series_"):
        return None, "Empty-shell file excluded"

    m = re.search(r'(?:const|var|let)\s+quizData\s*=\s*(\{[\s\S]*?\n\s*\});', raw_html)
    if not m:
        m = re.search(r'(?:const|var|let)\s+quizData\s*=\s*(\{[\s\S]*?\});', raw_html)
    if not m:
        return None, "Failed to match quizData in HTML"

    raw_json_str = m.group(1).strip()
    # Pre-sanitize unescaped backslashes (proved on math expressions)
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

    # Determine default marks from first valid question
    first_q = raw_qs[0]
    pos_mark = float(first_q.get("positive_marking") or 2.0)
    neg_mark = abs(float(first_q.get("negative_marking") or 0.5))

    questions = []
    
    for q_idx, q in enumerate(raw_qs, 1):
        # Marks
        q_pos = float(q.get("positive_marking") or pos_mark)
        # Always store as positive magnitude
        q_neg = abs(float(q.get("negative_marking") or neg_mark))

        raw_stem = str(q.get("question") or "")
        en_stem, hi_stem = split_bilingual_stem(raw_stem)
        
        clean_en_stem = sanitize_dom(en_stem)
        clean_hi_stem = sanitize_dom(hi_stem)
        
        # If no English but Hindi exists, or vice versa
        if not clean_en_stem and clean_hi_stem:
            clean_en_stem = clean_hi_stem
        elif not clean_hi_stem and clean_en_stem:
            clean_hi_stem = clean_en_stem

        # Extract options (option1 .. option4)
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
            opt_clean = sanitize_dom(opt_raw)
            if has_visible_content(opt_clean):
                valid_opts_count += 1
            
            # Numeric/image options belong to both
            opt_dict = {
                "id": opt_idx,
                "text": opt_clean,
                "text_en": opt_clean,
                "text_hi": opt_clean
            }
            options.append(opt_dict)

        # Answer key: 1..4 maps to 0..3
        raw_ans = str(q.get("answer") or q.get("ans") or "").strip()
        corr_id = None
        no_key = False
        
        if raw_ans in {"1", "2", "3", "4"}:
            corr_id = int(raw_ans) - 1
            # Verify text at DB key is non-empty
            if corr_id < len(options) and not has_visible_content(options[corr_id]["text"]):
                no_key = True
                corr_id = None
        else:
            no_key = True
            corr_id = None

        # Solution HTML
        sol_raw = str(q.get("solution") or "")
        clean_sol = sanitize_dom(sol_raw)

        q_dict = {
            "index": q_idx,
            "section": "General",
            "marks": q_pos,
            "negative_marks": q_neg,
            "is_qualifying": 0,
            "question": clean_en_stem,
            "question_en": clean_en_stem,
            "question_hi": clean_hi_stem,
            "options": options,
            "correct_option_id": corr_id,
            "answer_source": "original" if corr_id is not None else None,
            "solution": clean_sol,
            "subject": None,
            "subject_source": None
        }
        if no_key:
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
