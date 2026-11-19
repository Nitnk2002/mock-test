with open('ingestion/build.py', 'r', encoding='utf-8') as f:
    lines = f.readlines()

# Find where meta dict is built - look for classify_test call and what's passed
for i, line in enumerate(lines):
    stripped = line.strip()
    if 'lang' in stripped and ('meta' in stripped or 'Hindi' in stripped):
        if any(kw in stripped for kw in ['meta[', 'meta =', '"lang"', "'lang'"]):
            print(f'Line {i+1}: {line.rstrip()}')
