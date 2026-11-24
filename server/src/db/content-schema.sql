-- content.db Schema
-- Read-only database for mock tests, questions, and sections

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tests (
  id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  source_folder TEXT,
  category TEXT NOT NULL,
  test_type TEXT NOT NULL,
  subject TEXT,
  topic TEXT,
  exam TEXT,
  tier TEXT,
  series TEXT,
  mock_number INTEGER,
  language TEXT,
  languages TEXT NOT NULL DEFAULT '["en"]',
  template_cluster TEXT,
  total_questions INTEGER NOT NULL,
  playable_questions INTEGER NOT NULL,
  playable_marks REAL NOT NULL,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  keyed_questions INTEGER NOT NULL,
  unscored_count INTEGER NOT NULL DEFAULT 0,
  has_partial_key INTEGER NOT NULL DEFAULT 0,
  total_marks REAL NOT NULL,
  qualifying_marks REAL DEFAULT 0,
  marks_per_question REAL NOT NULL,
  negative_marks_per_question REAL NOT NULL,
  marks_source TEXT,
  marks_estimated INTEGER DEFAULT 0,
  duration_seconds INTEGER NOT NULL,
  original_duration_seconds INTEGER,
  duration_source TEXT,
  has_external_images INTEGER DEFAULT 0,
  has_mathjax INTEGER DEFAULT 0,
  has_sections INTEGER DEFAULT 0,
  sections_source TEXT,
  sections_unknown INTEGER DEFAULT 0,
  dead_image_count INTEGER DEFAULT 0,
  is_current INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  PRIMARY KEY (id, version)
);

CREATE INDEX IF NOT EXISTS idx_tests_current ON tests (id) WHERE is_current = 1;
CREATE INDEX IF NOT EXISTS idx_tests_category ON tests (category);
CREATE INDEX IF NOT EXISTS idx_tests_test_type ON tests (test_type);
CREATE INDEX IF NOT EXISTS idx_tests_hidden ON tests (is_hidden);
CREATE INDEX IF NOT EXISTS idx_tests_subject ON tests (subject);

CREATE TABLE IF NOT EXISTS test_sections (
  test_id TEXT NOT NULL,
  test_version INTEGER NOT NULL,
  section_index INTEGER NOT NULL,
  name TEXT NOT NULL,
  first_q INTEGER NOT NULL,
  last_q INTEGER NOT NULL,
  duration_seconds INTEGER,
  marks_per_question REAL,
  negative_marks REAL,
  is_qualifying INTEGER DEFAULT 0,
  PRIMARY KEY (test_id, test_version, section_index),
  FOREIGN KEY (test_id, test_version) REFERENCES tests (id, version) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS questions (
  test_id TEXT NOT NULL,
  test_version INTEGER NOT NULL,
  question_index INTEGER NOT NULL,
  question_id_original TEXT NOT NULL,
  section_name TEXT,
  marks REAL NOT NULL,
  negative_marks REAL NOT NULL,
  is_qualifying INTEGER DEFAULT 0,
  question_en TEXT,
  question_hi TEXT,
  options_json TEXT,
  correct_option_id INTEGER,
  answer_source TEXT,
  no_key INTEGER DEFAULT 0,
  media_missing INTEGER DEFAULT 0,
  unplayable_reason TEXT,
  solution_html TEXT,
  subject TEXT,
  subject_source TEXT,
  topic TEXT,
  PRIMARY KEY (test_id, test_version, question_index),
  FOREIGN KEY (test_id, test_version) REFERENCES tests (id, version) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_questions_test ON questions (test_id, test_version);
CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions (subject);

CREATE TABLE IF NOT EXISTS test_aliases (
  old_id TEXT PRIMARY KEY,
  kept_id TEXT NOT NULL
);
