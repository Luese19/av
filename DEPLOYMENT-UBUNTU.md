# AV Event Inventory - Ubuntu Server Deployment Guide

**Target Audience:** Developers on Fedora Workstation deploying to Ubuntu Server  
**Project:** AV Event Inventory (Node.js + Express + SQLite)  
**Architecture:** Single-server deployment with systemd process management

---

## 1. Prerequisites

### Fedora Local Workstation

```bash
# Update system
sudo dnf update -y

# Install required tools
sudo dnf install -y git nodejs npm podman buildah rsync openssh-clients

# Verify versions
node --version    # >= 22.x
npm --version
podman --version
git --version
```

**Optional but recommended:**
```bash
# SSH key for passwordless deployment
ssh-keygen -t ed25519 -C "deploy@av-inventory"
ssh-copy-id user@your-ubuntu-server
```

### Ubuntu Remote Server (22.04 LTS or 24.04 LTS)

```bash
# Will be installed in Server Preparation section
# - Node.js 22.x (via NodeSource)
# - SQLite3 runtime libraries
# - Nginx (reverse proxy)
# - systemd (built-in)
# - UFW firewall
```

---

## 2. Local Setup (Fedora)

### 2.1 Clone and Configure Project

```bash
# Clone repository
git clone https://github.com/Luese19/av.git
cd av

# Switch to main branch (production-ready)
git checkout main

# Install dependencies
npm ci

# Run tests to verify integrity
npm test
```

### 2.2 Environment Configuration

```bash
# Copy example environment file
cp .env.example .env.production

# Edit with production values
cat > .env.production << 'EOF'
NODE_ENV=production
PORT=3000
DB_PATH=/var/lib/av-inventory/av-inventory.sqlite
UPLOAD_DIR=/var/lib/av-inventory/uploads
APP_PASSWORD_FILE=/etc/av-inventory/app_password
SESSION_SECRET_FILE=/etc/av-inventory/session_secret
EOF
```

### 2.3 Generate Secure Secrets

```bash
# Generate APP_PASSWORD (min 16 chars)
openssl rand -base64 24 | tr -d '\n' > /tmp/app_password
cat /tmp/app_password

# Generate SESSION_SECRET (min 32 chars)
openssl rand -base64 48 | tr -d '\n' > /tmp/session_secret
cat /tmp/session_secret

# Save securely for server transfer
mkdir -p ~/av-secrets
cp /tmp/app_password ~/av-secrets/
cp /tmp/session_secret ~/av-secrets/
chmod 600 ~/av-secrets/*
```

### 2.4 Build Frontend Assets (if applicable)

```bash
# This project serves static files directly from public/
# No build step required - verify static files exist
ls -la public/
# Should show: app.js, index.html, styles.css, images, vendor/
```

---

## 3. Server Preparation (Ubuntu)

### 3.1 Initial Server Setup

```bash
# SSH into server
ssh user@your-ubuntu-server

# Update packages
sudo apt update && sudo apt upgrade -y

# Install essential packages
sudo apt install -y curl gnupg2 ca-certificates lsb-release ubuntu-keyring =====

# Create application user
sudo useradd --system --home-dir /var/lib/av-inventory --shell /bin/false av-inventory
sudo mkdir -p /var/lib/av-inventory/uploads
sudo chown -R av-inventory:av-inventory /var/lib/av-inventory============
```

### 3.2 Install Node.js 22.x (NodeSource)

```bash
# Add NodeSource repository
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -

# Install Node.js
sudo apt install -y nodejs

# Verify
node --version  # v22.x.x
npm --version
```

### 3.3 Install SQLite3 Runtime

```bash
sudo apt install -y sqlite3 libsqlite3-dev ===============
```

### 3.4 Install and Configure Nginx

```bash
sudo apt install -y nginx

# Create Nginx config
sudo tee /etc/nginx/sites-available/av-inventory << 'EOF'
server {
    listen 80;
    server_name your-domain.com;  # Replace with your domain or _

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN";
    add_header X-Content-Type-Options "nosniff";
    add_header X-XSS-Protection "1; mode=block";

    # Static files
    location /vendor/ {
        alias /var/lib/av-inventory/public/vendor/;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location /media/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }

    # Main application
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 60s;
        proxy_send_timeout 60s;
    }
}
EOF

# Enable site
sudo ln -sf /etc/nginx/sites-available/av-inventory /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default

# Test and reload
sudo nginx -t
sudo systemctl reload nginx
```

### 3.5 Configure Firewall (UFW)

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw --force enable
sudo ufw status
```

### 3.6 Deploy Secrets to Server

```bash
# On Fedora: transfer secrets
scp ~/av-secrets/app_password user@your-ubuntu-server:/tmp/
scp ~/av-secrets/session_secret user@your-ubuntu-server:/tmp/

# On Ubuntu: install secrets=======================================
sudo mkdir -p /etc/av-inventory
sudo mv /tmp/app_password /etc/av-inventory/
sudo mv /tmp/session_secret /etc/av-inventory/
sudo chown root:av-inventory /etc/av-inventory/*
sudo chmod 640 /etc/av-inventory/*
```

---

## 4. Deployment Process

### 4.1 Transfer Application Code

**Option A: Git Clone on Server (Recommended)**

```bash
# On Ubuntu server
sudo -u av-inventory git clone https://github.com/Luese19/av.git /var/lib/av-inventory/app
cd /var/lib/av-inventory/app
sudo -u av-inventory git checkout main
```

**Option B: Rsync from Fedora**

```bash
# On Fedora
rsync -avz --exclude 'node_modules' --exclude '.git' --exclude 'data' \
  --exclude '*.sqlite' --exclude '.env*' \
  ./ user@your-ubuntu-server:/tmp/av-deploy/

# On Ubuntu
sudo mv /tmp/av-deploy /var/lib/av-inventory/app
sudo chown -R av-inventory:av-inventory /var/lib/av-inventory/app
```

### 4.2 Install Production Dependencies

```bash
# On Ubuntu server
cd /var/lib/av-inventory/app
sudo -u av-inventory npm ci --omit=dev
```

### 4.3 Initialize Database

```bash
# Database auto-initializes on first run
# Verify schema creation
sudo -u av-inventory node -e "
const { createDatabase } = require('./src/database.js');
const db = createDatabase('/var/lib/av-inventory/av-inventory.sqlite');
console.log('Database initialized successfully');
db.close();
"
```

### 4.4 Create Systemd Service

```bash
sudo tee /etc/systemd/system/av-inventory.service << 'EOF'
[Unit]
Description=AV Event Inventory
After=network.target nginx.service
Wants=nginx.service

[Service]
Type=simple
User=av-inventory
Group=av-inventory
WorkingDirectory=/var/lib/av-inventory/app
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=DB_PATH=/var/lib/av-inventory/av-inventory.sqlite
Environment=UPLOAD_DIR=/var/lib/av-inventory/uploads
Environment=APP_PASSWORD_FILE=/etc/av-inventory/app_password
Environment=SESSION_SECRET_FILE=/etc/av-inventory/session_secret
ExecStart=/usr/bin/node src/server.js
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal
SyslogIdentifier=av-inventory

# Security hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/av-inventory
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
AmbientCapabilities=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
EOF

# Reload systemd
sudo systemctl daemon-reload
```

### 4.5 Start and Enable Service

```bash
# Start service
sudo systemctl start av-inventory

# Enable on boot
sudo systemctl enable av-inventory

# Check status
sudo systemctl status av-inventory
```

---

## 5. Post-Deployment Verification

### 5.1 Health Checks

```bash
# Check service status
sudo systemctl status av-inventory

# Check logs
sudo journalctl -u av-inventory -f

# Test health endpoint
curl -s http://localhost:3000/health | jq .

# Test through Nginx
curl -s http://localhost/health | jq .

# Test login endpoint
curl -s -X POST http://localhost/api/login \
  -H "Content-Type: application/json" \
  -d '{"password":"your-app-password"}' | jq .
```

### 5.2 Verify Database

```bash
# Check database file
ls -la /var/lib/av-inventory/av-inventory.sqlite

# Verify tables
sudo -u av-inventory sqlite3 /var/lib/av-inventory/av-inventory.sqlite ".tables"
# Should show: audit_log, categories, equipment, event_items, events, id_sequences, repairs, scans

# Check initial data
sudo -u av-inventory sqlite3 /var/lib/av-inventory/av-inventory.sqlite "SELECT * FROM categories;"
```

### 5.3 Verify File Uploads

```bash
# Check upload directory
ls -la /var/lib/av-inventory/uploads/

# Test file upload via API (requires auth)
# First login to get session cookie
curl -c cookies.txt -X POST http://localhost/api/login \
  -H "Content-Type: application/json" \
  -d '{"password":"your-app-password"}'

# Then test upload
curl -b cookies.txt -F "image=@test.jpg" \
  http://localhost/api/equipment
```

### 5.4 SSL/TLS Setup (Production) =================================

```bash
# Install Certbot
sudo apt install -y certbot python3-certbot-nginx

# Obtain certificate
sudo certbot --nginx -d your-domain.com

# Auto-renewal
sudo systemctl enable certbot.timer
sudo systemctl start certbot.timer
```

---

## 6. Service Management

### 6.1 Common systemd Commands

```bash
# Start service
sudo systemctl start av-inventory

# Stop service
sudo systemctl stop av-inventory

# Restart service
sudo systemctl restart av-inventory

# Reload config (after env changes)
sudo systemctl reload av-inventory

# View logs
sudo journalctl -u av-inventory -f          # Follow live
sudo journalctl -u av-inventory -n 100      # Last 100 lines
sudo journalctl -u av-inventory --since "1 hour ago"

# Check service status
sudo systemctl status av-inventory

# Enable/disable auto-start
sudo systemctl enable av-inventory
sudo systemctl disable av-inventory
```

### 6.2 Zero-Downtime Deployment

```bash
# On Fedora: push changes
git push origin main

# On Ubuntu: pull and restart
cd /var/lib/av-inventory/app
sudo -u av-inventory git pull origin main
sudo -u av-inventory npm ci --omit=dev
sudo systemctl reload av-inventory
```

### 6.3 Database Backup

```bash
# Create backup script
sudo tee /usr/local/bin/backup-av-inventory << 'EOF'
#!/bin/bash
BACKUP_DIR="/var/backups/av-inventory"
DATE=$(date +%Y%m%d-%H%M%S)
mkdir -p "$BACKUP_DIR"

# SQLite backup (consistent snapshot)
sqlite3 /var/lib/av-inventory/av-inventory.sqlite ".backup $BACKUP_DIR/av-inventory-$DATE.sqlite"

# Compress
gzip "$BACKUP_DIR/av-inventory-$DATE.sqlite"

# Keep last 30 days
find "$BACKUP_DIR" -name "*.gz" -mtime +30 -delete

echo "Backup saved: $BACKUP_DIR/av-inventory-$DATE.sqlite.gz"
EOF

sudo chmod +x /usr/local/bin/backup-av-inventory

# Test backup
sudo /usr/local/bin/backup-av-inventory

# Add to cron (daily at 2 AM)
sudo tee /etc/cron.d/av-inventory-backup << 'EOF'
0 2 * * * root /usr/local/bin/backup-av-inventory
EOF
```

### 6.4 Log Rotation

```bash
sudo tee /etc/logrotate.d/av-inventory << 'EOF'
/var/log/av-inventory/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    create 640 av-inventory av-inventory
}
EOF
```

---

## 7. Troubleshooting

### 7.1 Service Won't Start

```bash
# Check detailed logs
sudo journalctl -u av-inventory -n 50 --no-pager

# Common issues:
# 1. Port 3000 already in use
sudo ss -tlnp | grep :3000

# 2. Permission issues on DB/upload dirs
ls -la /var/lib/av-inventory/

# 3. Missing secrets
cat /etc/av-inventory/app_password
cat /etc/av-inventory/session_secret

# 4. Node version mismatch
node --version
```

### 7.2 Nginx 502 Bad Gateway

```bash
# Check if app is running on port 3000
curl -s http://127.0.0.1:3000/health

# Check Nginx error logs
sudo tail -f /var/log/nginx/error.log

# Verify Nginx config
sudo nginx -t
```

### 7.3 Database Locked Errors

```bash
# Check for stale processes
sudo lsof /var/lib/av-inventory/av-inventory.sqlite

# Kill if needed
sudo fuser -k /var/lib/av-inventory/av-inventory.sqlite

# Verify WAL mode
sudo -u av-inventory sqlite3 /var/lib/av-inventory/av-inventory.sqlite "PRAGMA journal_mode;"
```

---

## 8. Quick Reference

| Task | Command |
|------|---------|
| View live logs | `sudo journalctl -u av-inventory -f` |
| Restart app | `sudo systemctl restart av-inventory` |
| Check status | `sudo systemctl status av-inventory` |
| Update code | `cd /var/lib/av-inventory/app && sudo -u av-inventory git pull && sudo -u av-inventory npm ci --omit=dev && sudo systemctl reload av-inventory` |
| Backup DB | `sudo /usr/local/bin/backup-av-inventory` |
| View Nginx logs | `sudo tail -f /var/log/nginx/access.log /var/log/nginx/error.log` |
| Test health | `curl -s http://localhost/health` |

---

## 9. Security Checklist

- [ ] Strong `APP_PASSWORD` (24+ chars) and `SESSION_SECRET` (48+ chars)
- [ ] Secrets stored in `/etc/av-inventory/` with `640` permissions
- [ ] Application runs as dedicated `av-inventory` user
- [ ] Systemd hardening: `NoNewPrivileges`, `PrivateTmp`, `ProtectSystem=strict`
- [ ] Nginx rate limiting configured
- [ ] UFW firewall: only SSH (22) and HTTP/HTTPS (80/443) open
- [ ] SSL/TLS certificate via Let's Encrypt
- [ ] Daily database backups with retention
- [ ] Log rotation configured
- [ ] Regular security updates: `sudo apt update && sudo apt upgrade -y`

---

**Guide Version:** 1.0  
**Last Updated:** 2026-12-06  
**Project:** AV Event Inventory  
**Repository:** https://github.com/Luese19/av