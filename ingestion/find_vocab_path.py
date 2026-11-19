import json

with open('audit_report.json', 'r', encoding='utf-8') as f:
    files = json.load(f)['files']

count = 0
for f in files:
    fn = f.get('filename') or f.get('path') or ''
    if 'vocab' in fn.lower():
        print(f.get('path'))
        count += 1
        if count >= 10:
            break
print("Total with vocab:", count)
