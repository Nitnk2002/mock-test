import json, gzip, re, glob

# Let's inspect raw HTML in Pundit's mocks where <font color="..."> or <font size="..."> were commonly used
pundit_raws = glob.glob("PUNDIT'S PAID MOCKS/**/*.html", recursive=True)
olive_raws = glob.glob("OLIVEBOARD/**/*.html", recursive=True)

# Find 8 questions that specifically had <font> or dropped attributes in raw HTML on NOT / EXCEPT / underlined
font_samples = []

for rf in pundit_raws + olive_raws:
    with open(rf, 'r', encoding='utf-8', errors='ignore') as f:
        content = f.read()
    if '<font' in content.lower() and ('not' in content.lower() or 'except' in content.lower() or '<u>' in content.lower()):
        # Extract question chunk
        for m in re.finditer(r'(<font\b[^>]*>.*?(?:not|except|<u>).*?<\/font>)', content, re.I | re.DOTALL):
            raw_chunk = m.group(1)
            if len(raw_chunk) < 300:
                # Sanitize it
                clean_chunk = re.sub(r'<\/?font\b[^>]*>', '', raw_chunk, flags=re.I)
                clean_chunk = re.sub(r'\s+(?:color|size|face|style)=["\'][^"\']*["\']', '', clean_chunk, flags=re.I)
                font_samples.append({
                    "file": rf[:40],
                    "raw": raw_chunk.strip(),
                    "compiled": clean_chunk.strip()
                })
                if len(font_samples) >= 8:
                    break
    if len(font_samples) >= 8:
        break

for i, s in enumerate(font_samples, 1):
    print(f"\n==================================================")
    print(f"EXAMPLE {i} ({s['file']})")
    print("--------------------------------------------------")
    print(f"RAW HTML     : {s['raw']}")
    print(f"COMPILED HTML: {s['compiled']}")
