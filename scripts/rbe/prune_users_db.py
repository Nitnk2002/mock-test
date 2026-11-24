import sqlite3
import shutil
import os

src = 'server/data/users.db'
backup_dest = r'D:\Backups\users_db_backup_2026-11-24.db'

# 1. Back up
shutil.copy2(src, backup_dest)
print(f"Backed up {src} ({os.path.getsize(src)} bytes) to {backup_dest}")

# 2. Prune users.db
conn = sqlite3.connect(src)
c = conn.cursor()

c.execute("PRAGMA foreign_keys = ON;")

users_before = c.execute("SELECT count(*) FROM users").fetchone()[0]
attempts_before = c.execute("SELECT count(*) FROM attempts").fetchone()[0]
responses_before = c.execute("SELECT count(*) FROM attempt_responses").fetchone()[0]
print(f"Before prune: Users: {users_before}, Attempts: {attempts_before}, Responses: {responses_before}")

# Delete dev accounts and attempts (keep only admin user ID 1)
c.execute("DELETE FROM users WHERE id != 1")
c.execute("DELETE FROM attempts")
c.execute("DELETE FROM attempt_responses")
c.execute("DELETE FROM bookmarks")
c.execute("DELETE FROM sessions")

# Check if audit_logs table exists and clean it
tables = [t[0] for t in c.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
if 'audit_logs' in tables:
    c.execute("DELETE FROM audit_logs")

conn.commit()
c.execute("VACUUM")
conn.close()

# Verify after counts
conn = sqlite3.connect(src)
c = conn.cursor()
users_after = c.execute("SELECT id, username, display_name, role FROM users").fetchall()
attempts_after = c.execute("SELECT count(*) FROM attempts").fetchone()[0]
responses_after = c.execute("SELECT count(*) FROM attempt_responses").fetchone()[0]
bookmarks_after = c.execute("SELECT count(*) FROM bookmarks").fetchone()[0]
sessions_after = c.execute("SELECT count(*) FROM sessions").fetchone()[0]

print(f"After prune: Users ({len(users_after)}): {users_after}")
print(f"             Attempts: {attempts_after}")
print(f"             Responses: {responses_after}")
print(f"             Bookmarks: {bookmarks_after}")
print(f"             Sessions: {sessions_after}")
conn.close()
