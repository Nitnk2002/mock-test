import sqlite3
from pathlib import Path

con = sqlite3.connect('server/data/content.db')
db_tests = con.execute("SELECT id, title, source_folder FROM tests WHERE category = 'RBE'").fetchall()
print(f"Total RBE tests in DB: {len(db_tests)}")

rbe_folder = Path('RBE MOCKS')
all_rbe_files = sorted(list(rbe_folder.glob('*.html')))
print(f"Total HTML files in RBE MOCKS: {len(all_rbe_files)}")

# Get all source files or matching IDs
db_ids = set(r[0] for r in db_tests)

missing = []
for f in all_rbe_files:
    # Check if there's any test whose id ends with or contains a key part of f.stem
    # Or build standard id: 'RBE_MOCKS_' + sanitize(f.stem)
    found = False
    for t_id, title, src in db_tests:
        if f.name in (src or '') or t_id.endswith(f.stem) or f.stem in t_id:
            found = True
            break
    if not found:
        missing.append(f)

print(f"\nFiles in RBE MOCKS not in content.db: {len(missing)}")
for idx, m in enumerate(missing, 1):
    size = m.stat().st_size
    print(f"{idx:2d}. {m.name} ({size} bytes)")
