import re, html
from pathlib import Path

# Find raw files for Vocab Quiz 2 and 20
raw_files = list(Path('.').glob('**/PUNDIT*Vocab*QUIZ_2_*.html')) + list(Path('.').glob('**/PUNDIT*Vocab*QUIZ_20_*.html'))
print("Found raw files:", raw_files)

for rf in raw_files:
    text = rf.read_text(encoding='utf-8', errors='replace')
    print(f"\n==================== RAW: {rf.name} ====================")
    # Find first 3 questions in raw HTML
    q_matches = list(re.finditer(r'<div[^>]+class=[\'"][^\'"]*question-title[^\'"]*[\'"][^>]*>(.*?)</div>', text, re.DOTALL | re.I))
    if not q_matches:
        q_matches = list(re.finditer(r'id=[\'"]q_(\d+)[\'"][^>]*>(.*?)</div>\s*<div[^>]+class=[\'"]options', text, re.DOTALL | re.I))
    for i, m in enumerate(q_matches[:3]):
        print(f"--- Q{i+1} RAW ---")
        print(repr(m.group(0)[:300]))
