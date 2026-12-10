# AV Event Inventory - Docker Deployment Guide

**Project:** AV Event Inventory (Node.js + Express + SQLite)  
**Deployment:** Docker + Docker Compose with production-grade security  
**Target:** Any Linux server (Ubuntu, Debian, RHEL, etc.)

---

## 1. Docker Licensing for This Deployment

### ✅ **Docker is FREE for this use case**

| Component | License | Cost |
|-----------|---------|------|
| **Docker Engine** | Apache 2.0 | Free |
| **Docker Compose (v2 plugin)** | Apache 2.0 | Free |
| **Containerd** | Apache 2.0 | Free |
| **BuildKit** | Apache 2.0 | Free |
| **Node.js base image** | MIT | Free |
| **This application** | Your license | Free |

**No Docker Desktop subscription needed** - you're deploying on a Linux server using the open-source Docker Engine and Compose plugin. Docker Desktop (GUI) is only required for Mac/Windows development machines.

---

## 2. Prerequisites

### 2.1 Server Requirements

| Resource | Minimum | Recommended |
|----------|---------|-------------|
| CPU | 1 vCPU | 2 vCPU |
| RAM | 512 MB | 1 GB+ |
| Disk | 2 GB | 10 GB+ |
| OS | Linux (any modern distro) | Ubuntu 22.04/24.04 LTS |

### 2.2 Install Docker Engine + Compose Plugin

#### Ubuntu/Debian
```bash
# Update package index
sudo apt update

# Install prerequisites
sudo apt install -y ca-certificates curl gnupg lsb-release

# Add Docker's official GPG key
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

# Add Docker repository
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(lsb_release -cs) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

# Install Docker Engine + Compose plugin
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Verify installation
docker --version
docker compose version

# Add your user to docker group (logout/login required)
sudo usermod -aG docker $USER
```

#### RHEL/CentOS/Fedora
```bash
sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
```

---

## 3. Project Configuration

### 3.1 Clone Repository
```bash
git clone https://github.com/Luese19/av.git
cd av
git checkout main  # or testing branch
```

### 3.2 Create Environment File
```bash
cp .env.example .env
```

Edit `.env` with your production values:
```bash
cat > .env << 'EOF'
# Required: Path to secret files on HOST (not in container)
APP_PASSWORD_FILE=/opt/av-secrets/app_password
SESSION_SECRET_FILE=/opt/av-secrets/session_secret

# Optional: Override defaults
NODE_ENV=production
PORT=3000
EOF
```

### 3.3 Generate & Store Secrets

```bash
# Create secrets directory
sudo mkdir -p /opt/av-secrets
sudo chmod 700 /opt/av-secrets

# Generate secure secrets
openssl rand -base64 32 | tr -d '\n' | sudo tee /opt/av-secrets/app_password
openssl rand -base64 64 | tr -d '\n' | sudo tee /opt/av-secrets/session_secret

# Set permissions (readable by docker daemon)
sudo chmod 644 /opt/av-secrets/*

# Verify
cat /opt/av-secrets/app_password
cat /opt/av-secrets/session_secret
```

> **Important:** Save these values! You'll need `app_password` to log into the application.

---

## 4. Docker Files Overview

### 4.1 Dockerfile (Already in Project)
```dockerfile
# C:\av\Dockerfile
FROM node:24-bookworm-slim

ENV NODE_ENV=production
ENV PORT=3000
ENV DB_PATH=/data/av-inventory.sqlite
ENV UPLOAD_DIR=/data/uploads

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
RUN mkdir -p /data/uploads && chown -R node:node /data
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public

USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
```

**Key security features:**
- Runs as non-root `node` user (UID 1000)
- Read-only filesystem in compose
- Dropped all capabilities
- No new privileges

### 4.2 docker-compose.yml (Already in Project)
```yaml
# C:\av\compose.yaml
services:
  data-permissions:
    image: node:24-bookworm-slim
    user: "0:0"
    command: ["sh", "-c", "chown -R 1000:1000 /data"]
    restart: "no"
    volumes:
      - av-data:/data

  app:
    build: .
    restart: unless-stopped
    depends_on:
      data-permissions:
        condition: service_completed_successfully
    environment:
      NODE_ENV: production
      PORT: 3000
      DB_PATH: /data/av-inventory.sqlite
      UPLOAD_DIR: /data/uploads
      APP_PASSWORD_FILE: /run/secrets/app_password
      SESSION_SECRET_FILE: /run/secrets/session_secret
    secrets:
      - app_password
      - session_secret
    volumes:
      - av-data:/data
    ports:
      - "127.0.0.1:3000:3000"
    read_only: true
    tmpfs:
      - /tmp:rw,noexec,nosuid,size=64m
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 30s
      timeout: 5s
      retries: 3

volumes:
  av-data:

secrets:
  app_password:
    file: ${APP_PASSWORD_FILE:?Set APP_PASSWORD_FILE in .env}
  session_secret:
    file: ${SESSION_SECRET_FILE:?Set SESSION_SECRET_FILE in .env}
```

**Security highlights:**
- Secrets mounted at `/run/secrets/` (not in env vars)
- Read-only root filesystem
- No capabilities (`cap_drop: ALL`)
- Health checks built-in
- Data volume persists SQLite database
- Init container fixes permissions

---

## 5. Build and Run

### 5.1 Build the Image
```bash
# Build with BuildKit (faster, better caching)
DOCKER_BUILDKIT=1 docker compose build

# Or without BuildKit
docker compose build
```

### 5.2 Start Services
```bash
# Start in detached mode
docker compose up -d

# View logs
docker compose logs -f

# Check status
docker compose ps
```

### 5.3 Verify Deployment

```bash
# 1. Check container health
docker compose ps
# Should show: STATUS "Up X minutes (healthy)"

# 2. Test health endpoint
curl -s http://localhost:3000/health | jq .

# 3. Test login (use app_password from step 3.3)
curl -s -X POST http://localhost:3000/api/login \
  -H "Content-Type: application/json" \
  -d '{"password":"YOUR_APP_PASSWORD"}' | jq .

# 4. Verify database initialized
docker compose exec app sqlite3 /data/av-inventory.sqlite ".tables"
# Should show: audit_log categories equipment event_items events id_sequences repairs scans
```

---

## 6. Production: Reverse Proxy (Nginx)

### 6.1 Install Nginx
```bash
sudo apt install -y nginx
```

### 6.2 Configure Nginx
```bash
sudo tee /etc/nginx/sites-available/av-inventory << 'EOF'
server {
    listen 80;
    server_name your-domain.com;

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN";
    add_header X-Content-Type-Options "nosniff";

    # Static assets (served directly by Node in this app)
    location /vendor/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_cache_valid 1y;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/av-inventory /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

### 6.3 SSL with Let's Encrypt
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

---

## 7. Management Commands

| Task | Command |
|------|---------|
| View logs | `docker compose logs -f app` |
| Restart app | `docker compose restart app` |
| Stop all | `docker compose down` |
| Update & rebuild | `git pull && docker compose build && docker compose up -d` |
| View resource usage | `docker stats` |
| Backup database | `docker compose exec app sqlite3 /data/av-inventory.sqlite ".backup /data/backup.sqlite"` |
| Shell into container | `docker compose exec app sh` |

---

## 8. Zero-Downtime Updates

```bash
#!/bin/bash
# deploy.sh - Save as executable script

set -e

echo "Pulling latest code..."
git pull origin main

echo "Building new image..."
docker compose build

echo "Starting new container..."
docker compose up -d --no-deps app

echo "Waiting for health check..."
sleep 10

# Verify
if curl -sf http://localhost:3000/health > /dev/null; then
    echo "✅ Deployment successful"
else
    echo "❌ Health check failed, rolling back..."
    docker compose rollback app  # Requires custom rollback logic
    exit 1
fi
```

---

## 9. Backup Strategy

### 9.1 Database Backup Script
```bash
sudo tee /usr/local/bin/backup-av-docker << 'EOF'
#!/bin/bash
BACKUP_DIR="/opt/backups/av-inventory"
DATE=$(date +%Y%m%d-%H%M%S)
mkdir -p "$BACKUP_DIR"

# Use docker to run sqlite3 backup
docker compose exec -T app sqlite3 /data/av-inventory.sqlite ".backup /data/backup-$DATE.sqlite"

# Copy from container volume to host
docker cp $(docker compose ps -q app):/data/backup-$DATE.sqlite "$BACKUP_DIR/"

# Compress
gzip "$BACKUP_DIR/backup-$DATE.sqlite"

# Cleanup old backups (keep 30 days)
find "$BACKUP_DIR" -name "backup-*.sqlite.gz" -mtime +30 -delete

echo "Backup saved: $BACKUP_DIR/backup-$DATE.sqlite.gz"
EOF

sudo chmod +x /usr/local/bin/backup-av-docker

# Add to cron
sudo tee /etc/cron.d/av-backup << 'EOF'
0 2 * * * root /usr/local/bin/backup-av-docker
EOF
```

### 9.2 Volume Backup (Alternative)
```bash
# Backup entire data volume
docker run --rm -v av-data:/data -v /opt/backups:/backup alpine tar czf /backup/av-data-$(date +%Y%m%d).tar.gz -C /data .
```

---

## 10. Troubleshooting

### 10.1 Container Won't Start
```bash
# Check logs
docker compose logs app

# Common issues:
# 1. Secrets not found
ls -la /opt/av-secrets/

# 2. Port 3000 in use
sudo ss -tlnp | grep :3000

# 3. Permission denied on volume
docker compose logs data-permissions
```

### 10.2 Database Locked
```bash
# Check for stale locks
docker compose exec app ls -la /data/

# Force unlock (requires downtime)
docker compose down
docker run --rm -v av-data:/data alpine rm -f /data/av-inventory.sqlite-wal /data/av-inventory.sqlite-shm
docker compose up -d
```

### 10.3 Health Check Failing
```bash
# Manual health check
docker compose exec app node -e "fetch('http://127.0.0.1:3000/health').then(r=>console.log(r.ok)).catch(e=>console.error(e))"

# Check if app responds internally
docker compose exec app wget -qO- http://127.0.0.1:3000/health
```

---

## 11. Security Checklist

- [ ] Strong `app_password` (32+ chars) and `session_secret` (64+ chars)
- [ ] Secrets stored in `/opt/av-secrets/` with `644` permissions
- [ ] Containers run as non-root user (`node` / UID 1000)
- [ ] Read-only root filesystem (`read_only: true`)
- [ ] All capabilities dropped (`cap_drop: ALL`)
- [ ] No new privileges (`security_opt: no-new-privileges:true`)
- [ ] Port 3000 bound to localhost only (`127.0.0.1:3000:3000`)
- [ ] Nginx reverse proxy with rate limiting
- [ ] SSL/TLS via Let's Encrypt
- [ ] Daily database backups
- [ ] Regular image updates: `docker compose pull && docker compose build --no-cache`

---

## 12. Quick Reference

```bash
# Start everything
docker compose up -d

# View live logs
docker compose logs -f

# Rebuild after code changes
docker compose build && docker compose up -d

# Check health
curl http://localhost:3000/health

# Backup DB
docker compose exec app sqlite3 /data/av-inventory.sqlite ".backup /data/backup.sqlite"

# Complete teardown (including data)
docker compose down -v

# Update base image
docker compose pull && docker compose build --no-cache && docker compose up -d
```

---

**Guide Version:** 1.0  
**Docker Compose Version:** v2 (plugin)  
**Base Image:** `node:24-bookworm-slim`  
**Repository:** https://github.com/Luese19/av