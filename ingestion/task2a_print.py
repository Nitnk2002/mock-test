import json, re, html, gzip
from pathlib import Path

tests_dir = Path('public/data/tests')

raw_info = [
    ("624__the_solvers_THE PUNDITS Vocab - QUIZ 2_77350.html", "PUNDIT_S_PAID_MOCKS_624__the_solvers_THE_PUNDITS_Vocab_-_QUIZ_2_77350.json.gz"),
    ("731__the_solvers_THE PUNDITS Vocab - QUIZ 20_77333.html", "PUNDIT_S_PAID_MOCKS_731__the_solvers_THE_PUNDITS_Vocab_-_QUIZ_20_77333.json.gz")
]

for raw_name, gz_name in raw_info:
    print(f"\n{'='*35} {raw_name} {'='*35}")
    raw_path = Path(r"PUNDIT'S PAID MOCKS") / raw_name
    raw_text = raw_path.read_text(encoding='utf-8', errors='replace')
    m = re.search(r'const questions\s*=\s*(\[\s*\{.*?\}\s*\]);', raw_text, re.DOTALL)
    raw_qs = json.loads(m.group(1))
    
    gz_matches = list(tests_dir.glob(f"*/*/{gz_name}"))
    if not gz_matches:
        print("Not found in tests_dir!")
        continue
    with gzip.open(gz_matches[0], 'rt', encoding='utf-8') as f:
        compiled_data = json.load(f)
    compiled_qs = compiled_data['questions']
    
    for i in range(3):
        print(f"\n--- Question {i+1} ---")
        print("[RAW HTML]")
        print(raw_qs[i].get('question'))
        print("\n[COMPILED en]")
        print(compiled_qs[i]['question'].get('en'))
        print("\n[COMPILED hi]")
        print(compiled_qs[i]['question'].get('hi'))
