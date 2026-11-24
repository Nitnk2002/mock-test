import sqlite3
import re
from pathlib import Path

con = sqlite3.connect('server/data/content.db')
rbe_tests = con.execute("SELECT id, title, source_folder FROM tests WHERE category = 'RBE'").fetchall()

# Notice that in build.py:
# Each file in RBE MOCKS has a clean title / id generated.
# Let's inspect tests.id for RBE tests:
# Format: e.g. RBE_MOCKS_100_Reasoning_Sectional_Mains_Mock_1
db_ids = set(r[0] for r in rbe_tests)

rbe_folder = Path('RBE MOCKS')
all_rbe_files = sorted(list(rbe_folder.glob('*.html')))

def sanitize_id(filename):
    stem = Path(filename).stem
    # Replace non-alphanumeric with underscores
    clean = re.sub(r'[^a-zA-Z0-9_]', '_', stem)
    clean = re.sub(r'_+', '_', clean).strip('_')
    return f"RBE_MOCKS_{clean}"

# Map files to possible IDs
file_map = {}
for f in all_rbe_files:
    # check possible IDs
    s_id = sanitize_id(f.name)
    file_map[f] = s_id

matched = set()
unmatched_files = []

for f, s_id in file_map.items():
    if s_id in db_ids:
        matched.add(f)
    else:
        # Check partial match on test id
        found = False
        prefix = f.stem.split('_')[0]
        for db_id in db_ids:
            if db_id.startswith(f"RBE_MOCKS_{prefix}_"):
                matched.add(f)
                found = True
                break
        if not found:
            unmatched_files.append(f)

print(f"Total files in RBE MOCKS: {len(all_rbe_files)}")
print(f"Matched tests in DB: {len(matched)}")
print(f"Exact excluded files count: {len(unmatched_files)}")
print("\n--- The 13 Excluded Files ---")
for idx, f in enumerate(unmatched_files, 1):
    print(f"{idx:2d}. {f.name} (size: {f.stat().st_size} bytes)")
