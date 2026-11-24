import sqlite3

con = sqlite3.connect('server/data/content.db')
cur = con.cursor()

cur.execute("""
    UPDATE tests
    SET sections_source = 'single_section'
    WHERE category = 'RBE' AND has_sections = 0
""")
con.commit()

rows = con.execute("SELECT sections_source, COUNT(*) FROM tests WHERE category = 'RBE' GROUP BY sections_source").fetchall()
print("RBE sections_source distribution:")
for r in rows:
    print(f"  {r[0]}: {r[1]}")
con.close()
