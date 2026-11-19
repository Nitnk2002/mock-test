from pathlib import Path

plan_path = Path("C:/Users/Nitra/.gemini/antigravity/brain/84bfb401-e526-4ef0-9d7e-b9ecbbef617e/implementation-plan.md")
content = plan_path.read_text(encoding='utf-8')

content = content.replace("NOT IN ('original', 'title')", "NOT IN ('original', 'title', 'positional')")
plan_path.write_text(content, encoding='utf-8')
print("Updated NOT IN successfully")
