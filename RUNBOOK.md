# Operational Runbook: SSC Mock-Test Platform

This runbook covers operational procedures, common failure scenarios, troubleshooting steps, emergency account recovery, log inspection, and content update routines for the SSC Mock-Test Platform running on Oracle Cloud Always Free (Ubuntu).

---

## 1. Quick Service Inspection Commands

### Status & Process Health
```bash
# Check application status
sudo systemctl status mocktest.service

# Check Caddy / Nginx reverse proxy status
sudo systemctl status caddy   # or: sudo systemctl status nginx

# Check automated backup timer
sudo systemctl list-timers | grep mocktest-backup
sudo systemctl status mocktest-backup.service

# Check health endpoint locally
curl -i http://127.0.0.1:3000/healthz
```

### Inspecting Live Logs
```bash
# Stream live application logs
sudo journalctl -u mocktest.service -f

# View last 100 log lines with timestamps
sudo journalctl -u mocktest.service -n 100 --no-pager

# Stream Caddy reverse proxy logs
sudo journalctl -u caddy -f

# Inspect backup run logs
sudo journalctl -u mocktest-backup.service -n 50 --no-pager
```

---

## 2. Common Failure Scenarios & Troubleshooting

### Scenario A: Web Port Blocked (Connection Timed Out on Port 80/443)
**Cause:** Oracle Cloud's default Ubuntu images come with strict host-level `iptables` rules that drop all incoming traffic on ports 80 and 443 even if the Oracle Cloud Console VCN Ingress Rules allow them! Standard `ufw` commands will conflict with Oracle's default `iptables` chains.

**Resolution:**
Run these safe commands to open ports 80 and 443 in `iptables` and persist them across reboots:
```bash
# Insert ACCEPT rules ahead of Oracle's REJECT rule in the INPUT chain
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT

# Save the rules permanently using netfilter-persistent
sudo apt-get install -y iptables-persistent
sudo netfilter-persistent save
sudo netfilter-persistent reload

# Confirm rules are active
sudo iptables -L INPUT -v -n | grep -E "dpt:(80|443)"
```

---

### Scenario B: SSL Certificate Not Issued or Renewal Failed
**Symptoms:** Browser shows `NET::ERR_CERT_AUTHORITY_INVALID` or `502 Bad Gateway`.

**Troubleshooting:**
1. Verify domain DNS points to your VM's public IP:
   ```bash
   dig +short your-domain.com
   curl -4 ifconfig.co
   ```
2. Verify port 80 is reachable from the internet (Let's Encrypt ACME HTTP-01 challenge requires port 80):
   ```bash
   sudo lsof -i :80
   ```
3. If using Caddy:
   ```bash
   # Check Caddy certificate issuance logs
   sudo journalctl -u caddy -n 100 | grep -i "certificate"
   # Force reload
   sudo systemctl reload caddy
   ```
4. If using Nginx with Certbot:
   ```bash
   sudo certbot renew --dry-run
   ```

---

### Scenario C: SQLite Database Locked (`SQLITE_BUSY: database is locked`)
**Cause:** A long-running backup process, stuck transaction, or multiple simultaneous processes accessing `users.db` without WAL mode.

**Resolution:**
1. Check if SQLite WAL (Write-Ahead Logging) is enabled:
   ```bash
   sqlite3 /var/www/mock-test/server/data/users.db "PRAGMA journal_mode;"
   # Expected output: wal
   ```
2. If the database is busy, check what processes have the file open:
   ```bash
   sudo lsof /var/www/mock-test/server/data/users.db
   ```
3. If a stray node process is hanging:
   ```bash
   sudo systemctl restart mocktest.service
   ```
4. Check database integrity:
   ```bash
   sqlite3 /var/www/mock-test/server/data/users.db "PRAGMA quick_check;"
   ```

---

### Scenario D: Out of Disk Space or Out of Memory (OOM)
**Symptoms:** Node process crashes with `ENOSPC` or system kills Node with `Out of memory: Killed process`.

**Resolution:**
1. Check disk usage:
   ```bash
   df -h /
   ```
2. Clean journal logs and temporary files if disk is full:
   ```bash
   sudo journalctl --vacuum-size=200M
   sudo apt-get clean
   ```
3. Verify swap file on 1 GB RAM instances:
   ```bash
   free -h
   ```
   If `Swap: 0B`, create a 2 GB swap file immediately:
   ```bash
   sudo fallocate -l 2G /swapfile
   sudo chmod 600 /swapfile
   sudo mkswap /swapfile
   sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```

---

### Scenario E: Emergency Admin Password Reset via CLI
If you forget the admin password or are locked out due to failed attempts:
```bash
cd /var/www/mock-test/server

# Run the emergency admin reset utility
sudo -u mocktest node -e "
const { usersDb } = require('./src/db/connection');
const { hashPassword } = require('./src/utils/password');

async function reset() {
  const newPass = 'AdminNewPass@' + Math.floor(Math.random() * 89999 + 10000);
  const hash = await hashPassword(newPass);
  const now = new Date().toISOString();
  
  usersDb.prepare(\`
    UPDATE users 
    SET password_hash = ?, failed_login_count = 0, locked_until = NULL, must_change_password = 0, updated_at = ?
    WHERE role = 'admin'
  \`).run(hash, now);

  console.log('\n======================================================');
  console.log('✅ Admin password has been successfully reset:');
  console.log('   Username: admin');
  console.log('   New Password:', newPass);
  console.log('======================================================\n');
}
reset();
"
```

---

## 3. User Management & Member Account Provisioning

### Creating Candidate Accounts
1. Log in to the web platform as `admin`.
2. Click **Manage Users** in the top navigation bar.
3. Fill in the candidate's display name (e.g. `Ankit Verma`) and username (e.g. `ankit_v`).
4. The system auto-generates a temporary password and flags `must_change_password = 1`.
5. Provide the temporary credentials to the student. Upon their first login, they are required to choose their own personal password.

### Resetting a Student's Password
From the Admin web interface:
1. Navigate to **Manage Users**.
2. Click **Reset Password** next to the student's name.
3. The platform generates a new temporary password and prompts the student to change it upon next login.

---

## 4. Importing New Mock Tests (Updating `content.db`)

When you parse or build new mock tests locally on your PC:
1. Run `build.py` and `import_to_db.py` on your local PC to generate the new `content.db`.
2. Compute the checksum:
   ```bash
   sha256sum content.db
   ```
3. Upload `content.db` to the server via `rsync` or `scp` to a temporary directory:
   ```bash
   scp -P 22 content.db ubuntu@your-vm-ip:/tmp/content.db.new
   ```
4. On the server, atomically replace the active database:
   ```bash
   sudo install -o mocktest -g mocktest -m 440 /tmp/content.db.new /var/www/mock-test/server/data/content.db
   rm /tmp/content.db.new
   sudo systemctl restart mocktest.service
   ```
5. Verify health:
   ```bash
   curl http://127.0.0.1:3000/healthz
   ```
