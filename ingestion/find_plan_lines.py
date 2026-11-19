with open('C:/Users/Nitra/.gemini/antigravity/brain/84bfb401-e526-4ef0-9d7e-b9ecbbef617e/implementation-plan.md', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for i, l in enumerate(lines):
    if "('original', 'title')" in l:
        print(f"{i}: {l.strip()[:100]}")
