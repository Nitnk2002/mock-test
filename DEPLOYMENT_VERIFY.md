# Fresh Upload to Oracle VPS (no local test attempts)

Use this **before** the verification checklist below. It uploads code and the question bank only. `users.db` is never uploaded, so the server creates a fresh one on first start (no local attempts or test accounts). Replace `KEY` with your SSH key path and `IP` with the VM's public IP.

## A. From your PC (PowerShell)

```powershell
cd d:\Tweaks\mock-test

# Code only (excludes server/data, so no databases or local attempts)
tar -czf $env:TEMP\mocktest-code.tar.gz `
  --exclude=node_modules --exclude=.git --exclude=server/data --exclude=server/tests `
  --exclude=client/dist --exclude=OLIVEBOARD --exclude="PUNDIT'S PAID MOCKS" `
  --exclude=legacy-static --exclude=ingestion --exclude=public `
  Dockerfile .dockerignore docker-compose.yml client server deploy

scp -i KEY $env:TEMP\mocktest-code.tar.gz ubuntu@IP:~/
ssh -i KEY ubuntu@IP "mkdir -p ~/mock-test/data/media && tar -xzf ~/mocktest-code.tar.gz -C ~/mock-test"

# Question bank only (content.db is read-only; skip the sqlite3 line if not installed)
sqlite3 server\data\content.db "PRAGMA journal_mode = DELETE; VACUUM;"
scp -i KEY server\data\content.db ubuntu@IP:~/mock-test/data/content.db

# Optional: mirrored images (~1.3 GB), then set MEDIA_MIRRORED=true in .env
scp -i KEY -r server\data\media\* ubuntu@IP:~/mock-test/data/media/
```

## B. On the VM

```bash
ssh -i KEY ubuntu@IP
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu && newgrp docker

cd ~/mock-test
ls data/                                # must show content.db only, NO users.db
sudo chown -R 1000:1000 data
cp deploy/docker.env.example .env
nano .env                               # DOMAIN, SESSION_SECRET (openssl rand -hex 32), ADMIN_PASSWORD
docker compose up -d --build
docker compose logs app --tail 20       # expect "Server listening"
```

## C. Before you start

- Open ports **80 and 443** in the Oracle VCN Security List and in host `iptables` (see section 2 of [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)).
- Point your domain / DuckDNS name at the VM IP first, so Caddy can issue the HTTPS certificate.

## D. After it starts

- Log in as `admin` with the `ADMIN_PASSWORD` from `.env`, then add study-group accounts in Manage Users.
- Accidentally uploaded a `users.db`? Run `docker compose down`, `rm data/users.db*`, then `docker compose up -d`.
- To update later: repeat step A (tar + scp code), then `docker compose up -d --build`. Data in `~/mock-test/data` is kept.

Now continue with the checks below.

---
# Post-Install Verification Checklist (Docker deployment)

Run these on the Oracle VM **after** `docker compose up -d --build` (see section 0 of [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)). Each step shows the command, the expected result, and what to do if it fails. Run from `~/mock-test`.

> Only Caddy publishes ports (80/443). The app container is internal, so test it with `docker compose exec`, not `curl 127.0.0.1:3000` on the host.

---

## 1. Host & Docker

```bash
uname -m                       # aarch64 (Ampere) or x86_64
free -h                        # ~12 GB total
docker --version && docker compose version
docker ps                      # works without sudo (else: newgrp docker / re-login)
```

## 2. Required files and permissions

```bash
ls -la .env data/ data/media 2>&1 | head -20
stat -c '%u %n' data data/content.db      # owner uid must be 1000
sha256sum data/content.db                 # must equal checksum computed on your PC
```
- `data/content.db` missing -> re-upload with scp.
- Wrong owner -> `sudo chown -R 1000:1000 data`.
- `.env` must contain real `DOMAIN`, `SESSION_SECRET` (>= 32 chars) and `ADMIN_PASSWORD` (not a default).

## 3. Containers are up and healthy

```bash
docker compose ps
```
Expected: `app` shows `Up ... (healthy)` and `caddy` shows `Up`.
```bash
docker compose logs app --tail 30
```
Expected lines: `Admin user 'admin' ...` and `Server listening on http://0.0.0.0:3000 [production]`.

| Symptom in logs | Cause / fix |
|---|---|
| `FATAL CONFIGURATION ERROR ... ADMIN_PASSWORD` | Set a strong password in `.env`, then `docker compose up -d` |
| `FATAL CONFIGURATION ERROR ... SESSION_SECRET` | Use `openssl rand -hex 32` (>= 32 chars) |
| `SQLITE_CANTOPEN` / `unable to open database` | `sudo chown -R 1000:1000 data` |
| `Content DB invariant violation` | content.db is corrupt/wrong version; re-upload |
| Container restarting repeatedly | `docker compose logs app --tail 100` |

## 4. Health endpoint (inside the app container)

```bash
docker compose exec app curl -s http://127.0.0.1:3000/healthz
```
Expected: `{"status":"ok","usersDb":"ok","contentDb":"ok",...}`.
`"contentDb":"unmounted"` means `content.db` was not found at `/data/content.db`.

## 5. Native modules loaded (ARM64 build sanity)

```bash
docker compose exec app node -e "require('argon2');require('better-sqlite3');console.log('native modules OK')"
docker compose exec app node -v        # v22.x
```

## 6. Database settings applied

```bash
docker compose exec app node -e "
const D=require('better-sqlite3');
const u=new D('/data/users.db',{readonly:true});
console.log('journal_mode =',u.pragma('journal_mode',{simple:true}));
const c=new D('/data/content.db',{readonly:true});
console.log('tests =',c.prepare('select count(*) n from tests').get().n,
            'questions =',c.prepare('select count(*) n from questions').get().n);
"
```
Expected: `journal_mode = wal`, and non-zero test/question counts (about 2,099 tests).

## 7. HTTPS and DNS

```bash
dig +short YOUR_DOMAIN                 # must equal the VM public IP
curl -sI https://YOUR_DOMAIN | head -15
docker compose logs caddy --tail 30    # look for "certificate obtained successfully"
```
Expected headers: `HTTP/2 200`, `strict-transport-security`, `x-content-type-options: nosniff`, `x-frame-options: DENY`, `x-robots-tag: noindex, nofollow`, and a `content-security-policy`.

| Problem | Fix |
|---|---|
| Cert not issued | DNS not pointing at VM yet, or ports 80/443 blocked: re-check Oracle Security List **and** `sudo iptables -L INPUT -n --line-numbers` |
| Connection refused | `docker compose ps` (caddy up?), firewall rules persisted? (`sudo netfilter-persistent save`) |
| 502 from Caddy | app unhealthy: step 3 |

## 8. Frontend served correctly

```bash
curl -s https://YOUR_DOMAIN/ | grep -o '<title>.*</title>'     # SSC Mock Test Platform
curl -sI https://YOUR_DOMAIN/vendor/fontawesome/css/all.min.css | head -1   # 200
curl -sI https://YOUR_DOMAIN/vendor/mathjax/es5/tex-chtml.js | head -1      # 200
curl -s https://YOUR_DOMAIN/robots.txt                                       # Disallow: /
```
In a browser: login page loads with the warm cream / terracotta Claude-style theme; no console errors (F12).

## 9. API security behaviour

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://YOUR_DOMAIN/api/tests        # 401 (unauthenticated)
curl -s -o /dev/null -w "%{http_code}\n" https://YOUR_DOMAIN/api/admin/users  # 401
curl -s -o /dev/null -w "%{http_code}\n" https://YOUR_DOMAIN/.env              # 404
curl -sI https://YOUR_DOMAIN/api/auth/me | grep -i cache-control              # no-store
```

## 10. Login, session cookie and rate limiting

```bash
# Wrong password returns 401 and does not leak details
curl -s -X POST https://YOUR_DOMAIN/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"wrong"}' -w "\n%{http_code}\n"

# Correct login: expect 200 and Set-Cookie with HttpOnly; Secure; SameSite=Lax
curl -si -X POST https://YOUR_DOMAIN/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"YOUR_ADMIN_PASSWORD"}' | grep -iE 'HTTP/|set-cookie'
```
The cookie must include `HttpOnly`, `Secure`. If `Secure` is missing, `TRUST_PROXY`/`NODE_ENV` is wrong.

## 11. Real client IP reaches the app (needed for rate limiting)

```bash
docker compose exec app node -e "console.log(process.env.NODE_ENV, process.env.TRUST_PROXY)"   # production 1
```
Then in the admin panel, a new session's IP should show your real IP, not `172.x.x.x`.

## 12. Persistence and graceful restart

```bash
docker compose restart app
docker compose logs app --tail 8        # expect "SIGTERM received, shutting down gracefully..."
docker compose ps                       # healthy again within ~30 s
ls -la data/ | grep users.db            # users.db retained; -wal/-shm may appear while running
```
Log in again afterwards: sessions and accounts must still exist.

## 13. Resource usage

```bash
docker stats --no-stream
```
Expected at idle: `app` well under 4 GB limit (typically < 300 MB), `caddy` < 50 MB. Load test lightly by opening a test in 2-3 browsers.

## 14. Functional smoke test (browser)

1. Log in as `admin` -> open **Manage Users**: only `admin` exists, no placeholder accounts.
2. Create a student account -> log in via incognito -> forced password-change screen appears.
3. Open Library -> pick a test -> instructions -> start -> answer, mark for review, refresh the page (exam resumes) -> submit.
4. Result page shows score, sections, and solutions. Images load (if `MEDIA_MIRRORED=true`, from `/api/media/...`).
5. Toggle dark mode: warm charcoal theme, math expressions readable.
6. Analytics and Bookmarks pages load (these are lazy-loaded; first open fetches a small chunk).

## 15. Backup check

```bash
docker compose exec app node -e "require('better-sqlite3')('/data/users.db').backup('/data/verify-backup.db').then(()=>console.log('backup OK'))"
ls -la data/verify-backup.db && rm data/verify-backup.db
```
Schedule real backups with a cron entry, for example nightly:
```bash
( crontab -l 2>/dev/null; echo "0 3 * * * cd ~/mock-test && docker compose exec -T app node -e \"require('better-sqlite3')('/data/users.db').backup('/data/backup-'+new Date().toISOString().slice(0,10)+'.db')\" && find data -name 'backup-*.db' -mtime +14 -delete" ) | crontab -
```
Also copy `data/backup-*.db` off the VM periodically (rclone/scp).

## 16. Reboot survival

```bash
sudo reboot
# after ~1 minute, reconnect:
docker compose ps        # both services Up automatically (restart: unless-stopped)
curl -sI https://YOUR_DOMAIN | head -1
```
Docker itself starts on boot (`sudo systemctl is-enabled docker` -> enabled).

---

## Quick pass/fail summary

| # | Check | Pass criteria |
|---|---|---|
| 3 | Containers | app healthy, caddy up |
| 4 | /healthz | usersDb ok, contentDb ok |
| 7 | HTTPS | valid cert, security headers present |
| 9 | API security | 401 unauthenticated, `.env` 404 |
| 10 | Login | HttpOnly + Secure cookie |
| 12 | Restart | graceful shutdown, data intact |
| 16 | Reboot | everything returns on its own |

If everything passes, the deployment is production-ready. For updates later: rsync the code, `docker compose up -d --build`, then re-run steps 3, 4 and 7.
