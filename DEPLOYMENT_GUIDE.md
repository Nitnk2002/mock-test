# Step-by-Step Production Deployment Guide: Oracle Cloud Always Free (Ubuntu)

This guide walks you through deploying the SSC Mock-Test Platform to an **Oracle Cloud Infrastructure (OCI) Always Free** virtual machine running Ubuntu.

---

## 0. FASTEST PATH: Docker Deployment (recommended)

Everything (Node app + Caddy HTTPS) runs in containers; no Node install on the host. Do sections 1-3 (instance, firewall, SSH) first, then:

```bash
# 1. Install Docker + compose plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu && newgrp docker

# 2. Upload project (from your PC; excludes heavy/raw data) 
rsync -avz -P --exclude node_modules --exclude .git --exclude 'server/data' --exclude client/dist \
  --exclude OLIVEBOARD --exclude "PUNDIT'S PAID MOCKS" --exclude legacy-static --exclude ingestion \
  -e "ssh -i /path/to/key" ./ ubuntu@YOUR_IP:~/mock-test/

# 3. Upload content DB (+ optional media) into ./data
sqlite3 server/data/content.db "PRAGMA journal_mode = DELETE; VACUUM;"
ssh -i /path/to/key ubuntu@YOUR_IP "mkdir -p ~/mock-test/data/media"
scp -i /path/to/key server/data/content.db ubuntu@YOUR_IP:~/mock-test/data/content.db
# optional: rsync -avz -P -e "ssh -i /path/to/key" server/data/media/ ubuntu@YOUR_IP:~/mock-test/data/media/

# 4. On the server: configure and start
cd ~/mock-test
sudo chown -R 1000:1000 data            # container runs as uid 1000 (node)
cp deploy/docker.env.example .env && nano .env     # DOMAIN, SESSION_SECRET, ADMIN_PASSWORD
docker compose up -d --build
docker compose ps && docker compose exec app curl -s http://127.0.0.1:3000/healthz || docker compose logs app --tail 50
# Full post-install checks: see DEPLOYMENT_VERIFY.md
```

- Point your domain/DuckDNS A record at the VM IP **before** step 4 so Caddy can issue HTTPS.
- Data persists in `~/mock-test/data` (users.db lives there - back it up). 
- Update later: re-run rsync (step 2) then `docker compose up -d --build`.
- Logs: `docker compose logs -f app`. Backup users.db: `docker compose exec app node -e "require('better-sqlite3')('/data/users.db').backup('/data/backup-'+Date.now()+'.db').then(()=>console.log('ok'))"`
- Resource profiles: The default profile is **SMALL** (1 GB VPS / AMD Micro: heap 512 MB, content.db cache 64 MB, mmap 64 MB, users.db cache 16 MB). For Oracle Ampere A1 (12 GB RAM), switch to **LARGE** by uncommenting `RESOURCE_PROFILE=large` and `NODE_OPTIONS=--max-old-space-size=2048` in `.env` (or `/etc/mocktest/mocktest.env`). The app prints the active profile on startup.

### Docker Backup & Restore Commands
- **Online Atomic Backup (No Downtime):**
  ```bash
  # Option A: Run native backup script against host data volume
  USERS_DB_PATH="$HOME/mock-test/data/users.db" BACKUP_DIR="/var/backups/mocktest" ./deploy/backup.sh

  # Option B: Run online backup inside container
  docker compose exec app node -e "require('better-sqlite3')('/data/users.db').backup('/data/users_backup_'+Date.now()+'.db').then(()=>console.log('Backup created'))"
  ```
- **Database Restore (Atomic with Pre-Restore Safety Copy):**
  ```bash
  # 1. Stop the application container to release SQLite WAL locks
  docker compose stop app

  # 2. Run verified restore script targeting the host data volume
  USERS_DB_PATH="$HOME/mock-test/data/users.db" ./deploy/restore.sh /var/backups/mocktest/daily/users_YYYYMMDD.db.gz

  # 3. Fix UID/GID ownership and restart container
  sudo chown -R 1000:1000 data
  docker compose start app
  ```

The sections below describe the alternative **native (systemd + Caddy)** install; use one method or the other, not both.

---

## 1. Instance Creation & Hardware Sizing

### Recommended Shape (your VPS: 2 OCPU / 12 GB)
In the Oracle Cloud Console (**Compute > Instances > Create Instance**):
1. **Name:** `mocktest-production`
2. **Image:** **Ubuntu 24.04 LTS** (aarch64 if on Ampere)
3. **Shape:** `VM.Standard.A1.Flex` - **2 OCPU, 12 GB RAM** (ARM64). The Dockerfile and all scripts are multi-arch.
4. **Boot volume:** 100 GB+ (content.db is ~370 MB, media ~1.3 GB, backups grow).
5. **Networking:**
   - Virtual Cloud Network (VCN): Create new VCN with Internet Connectivity (Default).
   - Assign a Public IPv4 address: **Yes**.
6. **SSH Keys:**
   - Generate or upload your public SSH key (`id_ed25519.pub` or `id_rsa.pub`). Save the private key on your computer.
7. Click **Create** and wait for the instance status to show `RUNNING`.

---

## 2. Oracle VCN Security List & Host Firewall Configuration

### A. Oracle Cloud Console (VCN Ingress Rules)
Navigate to **Networking > Virtual Cloud Networks > your-vcn > Security Lists > Default Security List**:
Add the following Ingress Rules:
| Stateless | Source CIDR | IP Protocol | Source Port | Destination Port Range | Description |
|---|---|---|---|---|---|
| No | `0.0.0.0/0` (or your IP) | TCP | All | `22` | SSH Administration |
| No | `0.0.0.0/0` | TCP | All | `80` | HTTP / ACME SSL Challenges |
| No | `0.0.0.0/0` | TCP | All | `443` | HTTPS Web Application |

---

### B. Instance-Level Host Firewall (`iptables` vs `ufw`)
> [!IMPORTANT]
> **Do NOT use `ufw` on Oracle Ubuntu images.** Oracle Cloud installs customized `iptables` chains by default with a trailing `REJECT` rule. Enabling `ufw` creates conflicting chains and frequently locks you out of the server or leaves ports 80/443 unreachable.

Connect to your VM via SSH:
```bash
ssh -i /path/to/private_key ubuntu@YOUR_VM_PUBLIC_IP
```

Run these commands to insert ACCEPT rules ahead of the rejection rule and persist them across reboots:
```bash
# Insert port 80 and 443 rules ahead of the reject rule in INPUT chain
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT

# Install iptables-persistent to save the configuration permanently
sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent netfilter-persistent

# Save active rules
sudo netfilter-persistent save
sudo netfilter-persistent reload

# Confirm port 80 and 443 are active:
sudo iptables -L INPUT -v -n | grep -E "dpt:(80|443)"
```

---

## 3. SSH Hardening & Security Best Practices

Edit the SSH daemon configuration:
```bash
sudo nano /etc/ssh/sshd_config.d/99-hardening.conf
```
Paste the following:
```
PasswordAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
X11Forwarding no
MaxAuthTries 5
```
Restart the SSH service:
```bash
sudo systemctl restart ssh
```

Install and configure `fail2ban` for automated brute-force protection:
```bash
sudo apt-get install -y fail2ban
sudo systemctl enable --now fail2ban
```

---

## 4. System Prerequisites & Swap Configuration

Install build dependencies and utilities:
```bash
sudo apt-get update && sudo apt-get install -y \
  curl wget git build-essential python3 sqlite3 gzip libsqlite3-dev
```

### Configure 2 GB Swap File (optional safety net on 12 GB)
```bash
if [ ! -f /swapfile ]; then
    sudo fallocate -l 2G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi
free -h
```

---

## 5. Install Node.js Active LTS (Node 22.x)

Node 20 is nearing End-of-Life. Install the modern Node.js 22 LTS:
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v   # Should output v22.x.x
npm -v
```

---

## 6. Install Reverse Proxy (Caddy - Preferred)

Install Caddy (handles Let's Encrypt certificates automatically):
```bash
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update
sudo apt-get install -y caddy
```

---

## 7. Application Directory & Dedicated System User

Create a dedicated non-root user `mocktest` with no login shell:
```bash
sudo useradd -r -s /usr/sbin/nologin -d /var/www/mock-test mocktest
sudo mkdir -p /var/www/mock-test
sudo mkdir -p /etc/mocktest
sudo mkdir -p /var/backups/mocktest/daily /var/backups/mocktest/weekly
sudo chown -R mocktest:mocktest /var/www/mock-test /var/backups/mocktest
```

---

## 8. Deploying Code & Data to the Server

### Step A: Transfer Code and Prebuilt Client from Local PC
> [!TIP]
> Building Vite client assets on a 1 GB RAM instance (AMD Micro) can cause an Out-Of-Memory crash. Build the client locally on your computer and sync the prebuilt `client/dist/` assets to the VM!

On your **local computer**:
```bash
# 1. Build the client locally on your PC:
npm --prefix client run build

# 2. Transfer application to the VM via rsync (excludes git, node_modules, raw HTML, and local DBs):
rsync -avz -P \
  --exclude 'node_modules' \
  --exclude '.git' \
  --exclude 'server/data/*.db*' \
  --exclude 'OLIVEBOARD' \
  --exclude "PUNDIT'S PAID MOCKS" \
  --exclude 'server/scratch' \
  -e "ssh -i /path/to/private_key" \
  ./ ubuntu@YOUR_VM_PUBLIC_IP:/tmp/mocktest-upload/
```

On the **server**:
```bash
# 3. Move files to /var/www/mock-test and set ownership:
sudo mkdir -p /var/www/mock-test
sudo cp -r /tmp/mocktest-upload/* /var/www/mock-test/
sudo chown -R mocktest:mocktest /var/www/mock-test
rm -rf /tmp/mocktest-upload
```

*(Alternatively, if using a private Git repository, set up a deploy key and clone directly: `sudo git clone git@github.com:your-user/mock-test.git /var/www/mock-test`)*

---

### Step B: Transfer `content.db` (347 MB) & Media from Your Local PC
> [!IMPORTANT]
> `content.db` is 347 MB and is git-ignored. It must be copied directly from your local machine to the server. `content.db` is opened strictly **read-only** (`chmod 440`) by the server. `users.db` is generated directly on the server.

On your **local computer**:
```bash
# 1. Convert content.db to journal_mode=DELETE (ensures single-file read-only mount without WAL lock journals)
sqlite3 server/data/content.db "PRAGMA journal_mode = DELETE; VACUUM;"

# 2. Compute checksum locally:
sha256sum server/data/content.db

# 3. Transfer content.db via scp:
scp -P 22 -i /path/to/private_key server/data/content.db ubuntu@YOUR_VM_PUBLIC_IP:/tmp/content.db

# 4. (Optional) If you ran image mirroring locally, sync the media assets (approx 1.3 GB):
rsync -avz -P -e "ssh -i /path/to/private_key" server/data/media/ ubuntu@YOUR_VM_PUBLIC_IP:/tmp/media/
```

On the **server**:
```bash
# 4. Verify checksum matches local PC:
sha256sum /tmp/content.db

# 5. Install into server data directory with read-only permissions (440):
sudo mkdir -p /var/www/mock-test/server/data /var/www/mock-test/server/data/media
sudo install -o mocktest -g mocktest -m 440 /tmp/content.db /var/www/mock-test/server/data/content.db
rm -f /tmp/content.db

# 6. If media was transferred, place it under server/data/media:
if [ -d /tmp/media ]; then
    sudo cp -r /tmp/media/* /var/www/mock-test/server/data/media/
    sudo chown -R mocktest:mocktest /var/www/mock-test/server/data/media
    rm -rf /tmp/media
fi
```

---

### Step C: Configure Production Environment File
Create `/etc/mocktest/mocktest.env`:
```bash
sudo cp /var/www/mock-test/deploy/mocktest.env.example /etc/mocktest/mocktest.env
sudo chown root:mocktest /etc/mocktest/mocktest.env
sudo chmod 640 /etc/mocktest/mocktest.env
```

Generate secure secrets and edit the file:
```bash
# Generate 64-character session secret:
openssl rand -hex 32

# Generate strong admin password:
openssl rand -base64 16
```
Edit the file with `sudo nano /etc/mocktest/mocktest.env` and insert your generated `SESSION_SECRET` and `ADMIN_PASSWORD`.

---

## 9. Install Dependencies, Build Client & Start Service

Run the automated idempotent deployment script:
```bash
cd /var/www/mock-test
sudo chmod +x deploy/*.sh
sudo ./deploy/deploy.sh
```

Install and enable the systemd application service:
```bash
sudo cp deploy/mocktest.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mocktest.service
sudo systemctl status mocktest.service
```

Install and enable the nightly backup timer:
```bash
sudo cp deploy/mocktest-backup.service /etc/systemd/system/
sudo cp deploy/mocktest-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mocktest-backup.timer
sudo systemctl list-timers | grep mocktest
```

---

## 10. Configure Caddy Reverse Proxy & HTTPS

Edit `/etc/caddy/Caddyfile`:
```bash
sudo cp /var/www/mock-test/deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
```
Replace `mocktest.example.com` with your actual domain name (or free DuckDNS subdomain like `ssc-study-group.duckdns.org`).

Reload Caddy:
```bash
sudo systemctl reload caddy
```
Caddy will automatically contact Let's Encrypt, verify domain ownership via HTTP-01 on port 80, issue the SSL certificate, and serve HTTPS on port 443!

---

## 11. Off-Box Automated Backups via Encrypted rclone (`rclone crypt`)

To guarantee data survival even if the cloud instance is unexpectedly terminated or reinstalled, backups should be replicated off-box. To ensure student attempt records and personal data remain 100% confidential in cloud storage, use **rclone crypt** for end-to-end client-side AES-256 encryption.

### Step A: Install rclone
```bash
sudo apt-get install -y rclone
```

### Step B: Configure Base Cloud Storage Remote (`remote-storage`)
Run the interactive wizard as the `mocktest` system user:
```bash
sudo -u mocktest rclone config
```
1. Type `n` for New remote.
2. Name: `remote-storage`
3. Storage type: choose your preferred provider:
   - `drive` for Google Drive
   - `onedrive` for Microsoft OneDrive
   - `s3` for OCI Object Storage / AWS S3 / Cloudflare R2
4. Follow the interactive authentication instructions.
5. Test the base connection:
   ```bash
   sudo -u mocktest rclone lsd remote-storage:
   ```

### Step C: Configure Encrypted Wrapper Remote (`mocktest-crypt`)
Run `sudo -u mocktest rclone config` again:
1. Type `n` for New remote.
2. Name: `mocktest-crypt`
3. Storage type: Choose `crypt` (Encrypt/Decrypt a remote).
4. Remote to encrypt/decrypt: Enter `remote-storage:mocktest-backups`
5. Filename encryption: Select `standard` (encrypts filenames so file names like `users_20261119.db.gz` are hidden as random cipher text).
6. Directory name encryption: Select `true`.
7. Password: Enter a strong passphrase (and save it securely in your password manager!).
8. Password salt: Enter a strong salt (or choose generate).
9. Confirm and exit (`q`).

### Step D: Automated Nightly Off-Box Replication
Once configured, `deploy/backup.sh` automatically detects `mocktest-crypt:` and syncs encrypted copies of all verified daily and weekly archives off-box every night at 03:00 IST!

### Step E: One-Command Disaster Recovery from Remote
If you ever need to rebuild the server on a fresh machine or restore from cloud storage:
```bash
# Automatically finds the latest remote backup, downloads it, decrypts it, validates integrity, and restores:
sudo /var/www/mock-test/deploy/restore.sh --from-remote mocktest-crypt:
```

---

## 12. First-Run Production Smoke Checklist

Run through this verification checklist immediately after launching your live server:

1. **Service Running Under Dedicated User:**
   ```bash
   sudo systemctl status mocktest.service
   # Verify process is running as user "mocktest" (NOT root):
   ps aux | grep node
   ```
2. **Healthz Check (Both Databases):**
   ```bash
   curl -i http://127.0.0.1:3000/healthz
   # Expected response:
   # HTTP/1.1 200 OK
   # {"status":"ok","usersDb":"ok","contentDb":"ok","timestamp":"..."}
   ```
3. **Database Permissions & Read-Only Status:**
   ```bash
   ls -la /var/www/mock-test/server/data/
   # Verify content.db has permissions: -r--r----- (440)
   # Verify users.db has permissions:    -rw-rw---- (660)
   ```
4. **HTTPS & Security Headers Inspection:**
   ```bash
   curl -I https://your-domain.com
   # Verify response headers contain:
   # Strict-Transport-Security: max-age=63072000; includeSubDomains
   # X-Robots-Tag: noindex, nofollow
   # X-Content-Type-Options: nosniff
   # X-Frame-Options: DENY
   ```
5. **No Placeholder Accounts Verification:**
   - Log into `https://your-domain.com` with `admin` and your strong `ADMIN_PASSWORD`.
   - Open **Manage Users** (`/admin_users`).
   - Confirm **only** the `admin` account exists. Verify that zero placeholder accounts (e.g. `cand1`, `student_one`, `test_admin`) exist.
6. **Create Study Group Accounts:**
   - Add the 6–7 real candidate accounts for your study group members.
   - Note the initial temporary passwords.
7. **Forced Password Change Flow:**
   - In an incognito window, log in as one of the newly created student accounts.
   - Confirm the portal immediately presents the forced password change screen.
   - Update the password and confirm regular student access is granted.
8. **Automated Backup Timer:**
   ```bash
   sudo systemctl list-timers | grep mocktest
   # Verify NEXT scheduled trigger is set for 03:00 IST (21:30 UTC)
   ```

---

## 13. Oracle Cloud Idle Reclamation Prevention

Oracle Cloud Always Free instances can be automatically reclaimed if CPU, memory, and network utilization fall below 20% over 7 continuous days.
- **Mitigation 1 (Guaranteed):** Upgrade your Oracle Cloud account to **Pay As You Go (PAYG)**. Oracle never reclaims instances on PAYG accounts, and as long as you stay within the Always Free allowance limits (up to 4 OCPU / 24 GB ARM or 2 AMD micro VMs), your bill remains **$0.00**.
- **Mitigation 2:** Set up a free external uptime monitor (e.g. UptimeRobot or Cron-job.org) pinging `https://your-domain.com/healthz` every 5 minutes.
