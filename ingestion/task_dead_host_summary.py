import sqlite3

def check():
    conn = sqlite3.connect('server/data/content.db')
    cur = conn.cursor()
    dead_hosts = ['www.thepunditsofficial.in', 'thepunditstesting.hranker.com']
    print("Checking dead host occurrences in content.db...")
    for h in dead_hosts:
        cur.execute(f"SELECT count(*) FROM questions WHERE question_en LIKE '%{h}%' OR question_hi LIKE '%{h}%';")
        stems = cur.fetchone()[0]
        cur.execute(f"SELECT count(*) FROM questions WHERE options_json LIKE '%{h}%';")
        opts = cur.fetchone()[0]
        # In solutions, build.py replaced dead host images with placeholders!
        # So we can search for the placeholder or raw text
        cur.execute("SELECT count(*) FROM questions WHERE solution_html LIKE '%media-placeholder%';")
        placeholder_sols = cur.fetchone()[0]
        cur.execute(f"SELECT count(*) FROM questions WHERE media_missing = 1 AND (question_en LIKE '%{h}%' OR question_hi LIKE '%{h}%' OR options_json LIKE '%{h}%');")
        tot_miss = cur.fetchone()[0]
        print(f"Host: {h} -> Stems: {stems}, Options: {opts}, Solution Placeholders: {placeholder_sols}, Missing Questions: {tot_miss}")
    
    # Total unique questions with solution placeholders
    cur.execute("SELECT count(*) FROM questions WHERE solution_html LIKE '%media-placeholder%';")
    total_placeholder_sols = cur.fetchone()[0]
    print(f"Total questions with solution placeholders: {total_placeholder_sols}")

if __name__ == "__main__":
    check()
