import sqlite3
import json
import random
import re

conn = sqlite3.connect('server/data/content.db')
c = conn.cursor()

# Query all questions with &lt; or &gt; followed by uppercase letter / tag pattern
rows = c.execute('''
  SELECT test_id, question_index, question_en, question_hi
  FROM questions
  WHERE (question_en LIKE '%&lt;%' OR question_en LIKE '%&gt;%'
     OR question_hi LIKE '%&lt;%' OR question_hi LIKE '%&gt;%')
''').fetchall()

tag_like = []
for r in rows:
    stem = (r[2] or '') + ' ' + (r[3] or '')
    tags = re.findall(r'&lt;\s*/?\s*[a-zA-Z]+(?:\s+[^&gt;]*)?&gt;|&lt;[a-zA-Z]+', stem)
    if tags:
        tag_like.append((r[0], r[1], r[2], r[3], tags))

random.seed(42)
sampled = random.sample(tag_like, 15)

print(f"Total reasoning-inequality questions: {len(tag_like)}")
print("Sampled 15 random questions:")

for i, (tid, qidx, qen, qhi, tags) in enumerate(sampled, 1):
    raw_stem = (qen or qhi or '').strip()
    # In browser, dangerouslySetInnerHTML with sanitizeHtml preserves allowed tags (p, b, etc.)
    # and decodes &lt; to <, &gt; to >, &le; to <=, etc.
    # Text rendering in browser:
    from html import unescape
    # Strip HTML tags for clean display of the rendered text visible to student
    rendered_clean = re.sub(r'<[^>]+>', ' ', raw_stem)
    rendered_clean = unescape(rendered_clean)
    rendered_clean = re.sub(r'\s+', ' ', rendered_clean).strip()
    
    print(f"\n[{i:2d}] Test: {tid[:36]} | Q#{qidx}")
    print(f"     Raw Tag Patterns: {tags[:3]}")
    print(f"     Rendered Student View: \"{rendered_clean[:140]}...\"")
