-- 001_initial.sql
-- Create initial app schema

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  must_change_password INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  test_id TEXT NOT NULL,
  test_version INTEGER NOT NULL,
  mode TEXT NOT NULL,
  section_name TEXT,
  time_option TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  deadline TEXT,
  last_autosave_at TEXT NOT NULL,
  submitted_at TEXT,
  current_question_idx INTEGER DEFAULT 1,
  total_score REAL,
  max_possible_score REAL,
  correct_count INTEGER,
  incorrect_count INTEGER,
  unattempted_count INTEGER,
  positive_marks REAL,
  negative_marks_total REAL,
  accuracy_pct REAL,
  time_taken_seconds INTEGER,
  qualifying_score REAL,
  source_attempt_id INTEGER,
  question_set_json TEXT,
  is_excluded_from_leaderboard INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (source_attempt_id) REFERENCES attempts (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_attempts_user_test ON attempts (user_id, test_id);
CREATE INDEX IF NOT EXISTS idx_attempts_status ON attempts (status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_single_in_progress ON attempts (user_id) WHERE status = 'in_progress';

CREATE TABLE IF NOT EXISTS attempt_responses (
  attempt_id INTEGER NOT NULL,
  question_index INTEGER NOT NULL,
  chosen_option INTEGER,
  is_correct INTEGER,
  status TEXT NOT NULL,
  time_spent_seconds REAL DEFAULT 0,
  visit_count INTEGER DEFAULT 0,
  answer_changes INTEGER DEFAULT 0,
  section_name TEXT,
  subject TEXT,
  PRIMARY KEY (attempt_id, question_index),
  FOREIGN KEY (attempt_id) REFERENCES attempts (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_attempt_responses_subject ON attempt_responses (subject) WHERE subject IS NOT NULL;

CREATE TABLE IF NOT EXISTS attempt_section_scores (
  attempt_id INTEGER NOT NULL,
  section_name TEXT NOT NULL,
  correct INTEGER,
  incorrect INTEGER,
  unattempted INTEGER,
  score REAL,
  time_spent_seconds REAL,
  is_qualifying INTEGER DEFAULT 0,
  PRIMARY KEY (attempt_id, section_name),
  FOREIGN KEY (attempt_id) REFERENCES attempts (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id INTEGER NOT NULL,
  test_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, test_id),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS question_notes (
  user_id INTEGER NOT NULL,
  test_id TEXT NOT NULL,
  test_version INTEGER NOT NULL,
  question_index INTEGER NOT NULL,
  note_text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, test_id, test_version, question_index),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS test_overrides (
  test_id TEXT PRIMARY KEY,
  is_hidden INTEGER,
  duration_seconds INTEGER,
  updated_at TEXT NOT NULL
);
