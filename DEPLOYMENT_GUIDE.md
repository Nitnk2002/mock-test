# Step-by-Step Production Deployment Guide: Oracle Cloud Always Free (Ubuntu)

This guide walks you through deploying the SSC Mock-Test Platform to an **Oracle Cloud Infrastructure (OCI) Always Free** virtual machine running Ubuntu.

---

## 1. Instance Creation & Hardware Sizing

### Recommended Shape Choice
In the Oracle Cloud Console (**Compute > Instances > Create Instance**):
1. **Name:** `mocktest-production`
2. **Placement:** Default Availability Domain
3. **Image:** **Ubuntu 24.04 LTS** (or Ubuntu 22.04 LTS Minimal)
4. **Shape Selection:**
   - **Option A (Recommended): Ampere A1 (ARM64)**
     - Shape: `VM.Standard.A1.Flex`
     - CPU: 2 OCPU (or up to 4 OCPU Always Free)
     - Memory: 12 GB RAM (or up to 24 GB Always Free)
     - *Why:* Extremely generous RAM and CPU, compiles native Node.js modules effortlessly.
   - **Option B (Fallback): AMD Micro (x86_64)**
     - Shape: `VM.Standard.E2.1.Micro`
     - CPU: 1 OCPU
     - Memory: 1 GB RAM
     - *Note:* If using AMD Micro, you **must** configure a 2 GB swap file as documented below.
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

### Configure 2 GB Swap File (Crucial for 1 GB AMD Micro Instances)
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

### Step A: Clone the Repository on the Server
```bash
cd /var/www
sudo git clone <YOUR_GIT_REPOSITORY_URL> mock-test
sudo chown -R mocktest:mocktest /var/www/mock-test
```
*(Or upload the codebase from your computer via rsync if keeping it private.)*

---

### Step B: Transfer `content.db` (347 MB) from Your Local PC
> [!IMPORTANT]
> `content.db` is 347 MB and is git-ignored. It must be copied directly from your local machine to the server. `content.db` is opened strictly **read-only** by the server. `users.db` is generated directly on the server.

On your **local computer**:
```bash
# 1. Compute checksum locally:
sha256sum server/data/content.db

# 2. Transfer via rsync or scp:
scp -P 22 -i /path/to/private_key server/data/content.db ubuntu@YOUR_VM_PUBLIC_IP:/tmp/content.db
```

On the **server**:
```bash
# 3. Verify checksum matches local PC:
sha256sum /tmp/content.db

# 4. Install into server data directory with read-only permissions (440):
sudo mkdir -p /var/www/mock-test/server/data
sudo install -o mocktest -g mocktest -m 440 /tmp/content.db /var/www/mock-test/server/data/content.db
rm /tmp/content.db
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

## 11. First-Run Admin Steps

1. Open your browser and navigate to `https://your-domain.com`.
2. Log in using `admin` and the strong password you configured in `/etc/mocktest/mocktest.env`.
3. Navigate to **Manage Users** (`/admin_users`).
4. Create the 6–7 student accounts for your study group members.
5. Provide each member with their temporary credentials.
6. Verify no placeholder or test accounts exist.

---

## 12. Oracle Cloud Idle Reclamation Prevention

Oracle Cloud Always Free instances can be automatically reclaimed if CPU, memory, and network utilization fall below 20% over 7 continuous days.
- **Mitigation 1 (Guaranteed):** Upgrade your Oracle Cloud account to **Pay As You Go (PAYG)**. Oracle never reclaims instances on PAYG accounts, and as long as you stay within the Always Free allowance limits (up to 4 OCPU / 24 GB ARM or 2 AMD micro VMs), your bill remains **$0.00**.
- **Mitigation 2:** Set up a free external uptime monitor (e.g. UptimeRobot or Cron-job.org) pinging `https://your-domain.com/healthz` every 5 minutes.
