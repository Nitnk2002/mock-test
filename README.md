# Private Mock Test Platform

A private, fast, mobile-friendly Computer-Based Test (CBT) practice platform built for ~2,100 mock-test HTML archives. Compiles bloated source files into lightweight, deterministic, bilingual gzip bundles served statically via **GitHub + Vercel**.

---

## Architecture & Features

- **Extreme Compression**: Compiles 553 MB of raw HTML archives into **~48 MB of deterministic `.json.gz` files** using Option 4 (client-side in-browser streaming decompression).
- **Client-Side Gzip Streaming**: Fast decompression in modern browsers via native `DecompressionStream('gzip')` with automatic fallback to `fflate` for legacy environments.
- **Bilingual Interface**: Separate `en` and `hi` fields with instant toggle button in the player.
- **MathJax & Diagrams**: Automatic dynamic MathJax rendering for LaTeX equations; preserves external diagram URLs.
- **Privacy & Security**:
  - Enforced private GitHub repository.
  - Vercel Edge Middleware (`middleware.js`) password protection via HTTP Basic Auth.
  - `robots.txt` (`Disallow: /`) and `X-Robots-Tag: noindex, nofollow` headers to block search engines.
  - Raw original files remain strictly outside Git via `.gitignore`.
- **CBT Practice Player**:
  - Standard exam countdown timer with warning animations.
  - Sectional navigation (for Tier-2 multi-section papers).
  - Question status palette (Not Visited, Not Answered, Answered, Marked for Review).
  - Detailed solution review with step-by-step explanations.
  - **"Retry Mistakes Only"** mode for targeted revision.
- **Offline Progress Persistence**:
  - `localStorage` state tracking per test.
  - One-click JSON backup export and import to ensure study progress is never lost.

---

## Directory Structure

```
mock-test/
├── build.py                  # Main parser, compiler, and site builder
├── audit.py                  # Audit script for analyzing source archives
├── middleware.js             # Root Vercel Edge Middleware (HTTP Basic Auth)
├── vercel.json               # Vercel routing, headers, and outputDirectory: "public"
├── .gitignore                # Protects original files from Git tracking
├── README.md                 # Documentation
├── excluded.csv              # List of excluded duplicate / broken files
├── parse_failures.csv        # Validation / extraction error logs
├── classification.csv        # Exam & tier taxonomy mapping
│
└── public/                   # Static site deployed to Vercel
    ├── index.html            # Test library dashboard & search
    ├── app.js                # Search, filter, sorting, and progress logic
    ├── player.html           # Unified CBT exam player
    ├── player.js             # Timer, palette, review, and scoring engine
    ├── style.css             # Responsive theme (light/dark mode)
    ├── robots.txt            # Search crawler exclusion
    └── data/
        ├── index.json        # Fast metadata index of all compiled tests
        └── tests/            # Deterministic gzipped test payloads (*.json.gz)
```

---

## Build Commands

### 1. Initial 100-Test Slice (Current State)
Compiled a slice of 100 representative tests across all template families for initial verification on Vercel:
```bash
python build.py --slice 100 --spot-check
```

### 2. Full Build (All 2,104 Unique Tests)
To compile the complete library across all exams:
```bash
python build.py --all --spot-check
```

---

## Local Preview

To run and practice tests locally:
```bash
python -m http.server 8000 -d public
```
Open your browser to: `http://localhost:8000`

---

## Production Security & User Management

### 1. Production Startup Checks
When running in production (`NODE_ENV=production`), the server enforces strict security validations and will refuse to start if:
- `ADMIN_PASSWORD` is unset, empty, or set to a default value (`Admin@123`, `admin123`, etc.).
- Cookies are transmitted over non-HTTPS connections (`Secure` flag is enforced automatically in production).

To start in production:
```bash
export NODE_ENV=production
export ADMIN_PASSWORD=<your-strong-unique-password>
export SESSION_SECRET=$(openssl rand -hex 32)
node server/src/index.js
```

### 2. User Accounts & Placeholder Account Policy
> **IMPORTANT: Delete Placeholder Accounts Before Production**
> - Running `node server/src/db/seed.js --with-members` is intended **strictly for local development and testing**.
> - **Never run `--with-members` in production.**
> - In production, initialize only the admin account using `ADMIN_PASSWORD`, and create all candidate accounts individually via the Admin Console (`/api/admin/users`).
> - If any placeholder accounts (`student1`–`student6`) exist in `users.db`, delete them from the Admin Console before opening the platform to candidates.


### Step 1: Initialize Git and Create a Private GitHub Repository
```bash
git init
git add .
git commit -m "feat: initial mock test practice platform"
```

Create a **PRIVATE** GitHub repository (e.g. named `mock-practice`):
- Using GitHub Web UI: Create a new repository, check **Private**, and push:
  ```bash
  git remote add origin https://github.com/<YOUR_USERNAME>/mock-practice.git
  git branch -M main
  git push -u origin main
  ```
- Or using GitHub CLI (`gh`):
  ```bash
  gh repo create mock-practice --private --source=. --push
  ```

### Step 2: Connect to Vercel
1. In your [Vercel Dashboard](https://vercel.com/dashboard), click **Add New...** -> **Project**.
2. Select your private `mock-practice` GitHub repository.
3. Configure the project settings:
   - **Framework Preset**: `Other`
   - **Root Directory**: `./`
   - **Build Command**: *(Leave empty)*
   - **Output Directory**: `public`
4. Configure Environment Variables for Basic Auth:
   - `SITE_USER`: your desired username
   - `SITE_PASS`: your desired strong password
5. Click **Deploy**.

---

## Post-Deployment Verification Checklist

1. **Authentication Prompt**: Open your Vercel deployment URL in an Incognito window. Verify browser displays HTTP Basic Auth prompt.
2. **Access Granted**: Enter `SITE_USER` and `SITE_PASS`. Verify the test library loads with stats and search filters.
3. **Open a Test**: Click "Start Test" on any test card. Verify the player loads, timer starts, and question text renders.
4. **Bilingual Toggle**: On bilingual tests, click `EN | hi` to confirm smooth switching between English and Hindi text.
5. **Submission & Review**: Select answers, submit the test, and confirm score calculation, solution review, and "Retry Mistakes Only" mode.
6. **Robots Check**: Verify `https://<YOUR_DEPLOY_URL>/robots.txt` returns `User-agent: *\nDisallow: /`.
7. **Privacy Check**: Confirm the GitHub repository settings page shows repository visibility is **Private**.
