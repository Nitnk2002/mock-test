# Implementation Progress: Private SSC Mock Test Platform

This document tracks the progress of the implementation plan execution.

## Phase 0: Project Scaffolding
- [x] **0.0:** Move legacy static site (`player.*`, `app.*`, `index.html`, `style.css`) to `legacy-static/` (keeping `public/data/` intact); re-initialize git repository cleanly without committed large test payloads.
- [x] **0.1:** Initialize two independent packages (`server`, `client`) without root npm workspaces.
- [x] **0.2:** Scaffold Express server with two DB connections (`app.db` rw WAL, `content.db` read-only; `PRAGMA foreign_keys = ON;`).
- [x] **0.3:** Download and vendor MathJax 3.x in `server/public/vendor/mathjax/` and create self-hosted `server/public/vendor/mathjax/mathjax-config.js` (no inline scripts). Automated CSP verification in `server/tests/security.test.js` passes.
- [x] **0.4:** Download and vendor Font Awesome 6.x in `server/public/vendor/fontawesome/`.
- [x] **0.5:** Scaffold React + Vite client in `client/`.
- [x] **0.6:** Configure Vite proxy to Express (`/api/*` -> `http://localhost:3000`).
- [x] **0.7:** Add `.env.example`, `.gitignore` (ignoring node_modules, .env, *.db*, audit_report.json, public/data/, *.json.gz, server/data/, raw HTML folders).
- [x] **0.8:** Configure Express to serve React build and vendored assets in production with tight CSP.
- [x] **0.9:** Response compression middleware (`compression`).
- [x] **Phase 0 Stop Gate:** Server starts, health endpoint returns `{status:"ok"}`, client builds/runs, MathJax and Font Awesome served locally from `/vendor/`, CSP header validated, no inline scripts.

## Phase 0.5: Data Fix Pass (Pre-Import)
- [x] **0.5.1:** Audit current data quality (`ingestion/audit_data_quality.py`): print real counts from `index.json`.
- [x] **0.5.2:** Anchor `build.py` paths to repo root via `__file__`. Update subject mapping logic: 5 normalized subjects using word boundaries `\b`, distinct subject count, case-sensitive `\bIT\b` for Computer Knowledge, and composite section resolution (Test cases A–D verified).
- [x] **0.5.3:** Verify T3 tests derive sections from `.q-section` runs.
- [x] **0.5.4:** Review and fix test_type classification (`full` vs `subject` vs `topic`).
- [x] **0.5.5:** Create `ingestion/overrides.csv`.
- [x] **0.5.6:** Full rebuild with fixes: `python ingestion/build.py --all` (2,099 tests compiled, 0 parse failures).
- [x] **0.5.7:** Reconcile index counts: `ingestion/validate_import.py` prints real counts from `index.json`, compares against baseline (`audit_report.json`), outputs diff (0 unexpected drops), and prints NULL-subject question breakdown by reason.
- [x] **Phase 0.5 Stop Gate:** Rebuilt `.json.gz` files reconciled; 0 unexpected drops; NULL-subject breakdown verified. STOP HERE.

### Gate 0.5.7 Audit Report Summary (Second Pass Complete):
- **Rebuild Execution**: Started `2026-11-18 14:43:14`, ended `2026-11-18 14:45:37` (duration: 2m 23s). 2,099/2,099 `.json.gz` payloads rewritten. 0 parse failures.
- **Classification Refinement**:
  - `SHIFT_PATTERN` fixed to handle delimiter-independent word boundaries (`(?<![A-Za-z0-9])(?:shift|pyp|pyq|previous[_\s-]*year)(?![A-Za-z0-9])`), matching all 132 previous year shift tests.
  - ProMocks full mock exclusion removed for 100Q tests; 35 ProMocks full mock tests classified as `full`.
  - Full-size tests total: 502 tests (370 `full` + 132 `previous_year`), matching audit ground truth (351+45 100Q, 89 150Q, 17 200Q).
- **Computer Knowledge & Section Mapping**:
  - `parse_t2` section flattening includes un-nested modules (`Computer Knowledge` 20Q) and maps `Module 2` to `General Awareness` (25Q) in Tier-2 tests.
  - Verified 3 Tier-2 sample tests (Oliveboard, Mocks-Wallah, Pundits) yielding expected 30 Quant / 30 Reasoning / 45 English / 25 GA / 20 Computer.
  - `TOPIC_SECTION_MAP` maps 27 topic-based section labels (`Trigonometry`, `Profit & Loss`, `Algebra`, `Percentage`, etc.) directly to canonical subjects.
- **T5 PART A-D Search**: All 51 T5 raw HTML files searched; zero part-to-subject mappings found in HTML; sections remain unmapped (`NULL`) as specified.
- **Independent Question Counts**: 100% match across all 2,099 tests against raw HTML (HTML parser for T3 `.q-card`, JSON parse of JS arrays for T1, T2, T4, T5). 0 mismatches across all clusters.
- **Subject Coverage**:
  - `original`: 65,967 (68.9%)
  - `title`: 4,831 (5.0%)
  - **Trusted Total (`original` + `title`)**: **70,798 questions (73.9% coverage)**
  - Canonical subjects: English (21,139), General Awareness (18,169), Quantitative Aptitude (15,671), Reasoning (14,119), Computer Knowledge (1,700).
  - `tagger`: 3,763 (3.9%) [excluded from analytics]
  - `NULL / unknown`: 21,233 (22.2%)
- **Server Polish**: `app.disable('x-powered-by')` enabled. No root `package-lock.json` staged.
- **Git Status**: 0 commits, clean repo. Phase 1 NOT started.
