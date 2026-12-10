# AV Event Inventory - Quick Start Guide

**Get running in 5 minutes on any platform (Linux, macOS, Windows, Fedora)**

---

## Prerequisites

- **Node.js 22+** and **npm**
- **Docker + Compose plugin** (for containerized deployment)

---

## Option 1: Local Development (Node.js)

```bash
# 1. Clone
git clone https://github.com/Luese19/av.git
cd av

# 2. Install deps
npm ci

# 3. Create secrets
mkdir -p secrets
chmod 700 secrets
openssl rand -base64 36 > secrets/app_password
openssl rand -hex 32 > secrets/session_secret
chmod 600 secrets/*

# 4. Run tests (optional but recommended)
npm test

# 5. Start server
npm start

# 6. Open http://localhost:3000
# Login with password from: cat secrets/app_password
```

---

## Option 2: Docker (Recommended for consistency)

### Linux / Fedora / Ubuntu / WSL2
```bash
# 1. Install Docker + Compose plugin
# Fedora:
sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
newgrp docker

# Ubuntu:
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
newgrp docker

# 2. Clone & configure
git clone https://github.com/Luese19/av.git
cd av
mkdir -p ~/av-secrets
openssl rand -base64 32 > ~/av-secrets/app_password
openssl rand -base64 64 > ~/av-secrets/session_secret

cat > .env << EOF
APP_PASSWORD_FILE=/home/$USER/av-secrets/app_password
SESSION_SECRET_FILE=/home/$USER/av-secrets/session_secret
EOF

# 3. Deploy
docker compose up -d --build

# 4. Verify
curl http://localhost:3000/health
# Login with: cat ~/av-secrets/app_password
```

### macOS / Windows (Docker Desktop)
```bash
# 1. Install Docker Desktop from docker.com
# 2. Enable "Use Docker Compose V2" in Settings

# 3. Clone & configure
git clone https://github.com/Luese19/av.git
cd av
mkdir -p ~/av-secrets
openssl rand -base64 32 > ~/av-secrets/app_password
openssl rand -base64 64 > ~/av-secrets/session_secret

# macOS/Linux paths in .env:
cat > .env << EOF
APP_PASSWORD_FILE=/Users/$USER/av-secrets/app_password
SESSION_SECRET_FILE=/Users/$USER/av-secrets/session_secret
EOF

# Windows paths in .env (use forward slashes):
# APP_PASSWORD_FILE=C:/Users/YOURNAME/av-secrets/app_password

# 4. Deploy
docker compose up -d --build

# 5. Verify
curl http://localhost:3000/health
```

---

## Option 3: Production Server (Ubuntu + Nginx + SSL)

See **[DEPLOYMENT-UBUNTU.md](DEPLOYMENT-UBUNTU.md)** for complete guide with:
- Nginx reverse proxy
- Let's Encrypt SSL
- systemd service management
- Automated backups
- Security hardening

---

## Option 4: Docker on Production Server

See **[DOCKER-DEPLOYMENT.md](DOCKER-DEPLOYMENT.md)** for:
- Docker Compose with secrets
- Health checks
- Zero-downtime updates
- Backup strategies

---

## Common Commands

| Task | Command |
|------|---------|
| View logs (local) | `npm start` output |
| View logs (Docker) | `docker compose logs -f app` |
| Stop (Docker) | `docker compose down` |
| Restart (Docker) | `docker compose restart app` |
| Update code | `git pull && docker compose up -d --build app` |
| Run tests | `npm test` |
| Backup DB (Docker) | `docker compose exec app sqlite3 /data/av-inventory.sqlite ".backup /data/backup.sqlite"` |

---

## Project Structure

```
av/
├── src/              # Express server + API routes
│   ├── app.js        # Main app factory
│   ├── server.js     # Entry point
│   └── database.js   # SQLite schema + helpers
├── public/           # Frontend (vanilla JS + CSS)
│   ├── app.js        # SPA logic
│   ├── index.html
│   └── styles.css
├── test/             # Node.js test suite
├── Dockerfile        # Container image
├── compose.yaml      # Docker Compose (production)
├── package.json
└── .env.example      # Environment template
```

---

## Default Ports

| Service | Port | Notes |
|---------|------|-------|
| App (Node.js) | 3000 | Localhost only in Docker |
| Nginx (prod) | 80/443 | Reverse proxy to app |

---

## Troubleshooting

| Issue | Fix |
|-------|-----|
| `Permission denied` on Docker | `sudo usermod -aG docker $USER && newgrp docker` |
| Port 3000 in use | `lsof -ti:3000 \| xargs kill -9` |
| Secrets not found | Check `.env` paths are absolute and files exist |
| DB locked | `docker compose down && docker volume rm av-av-data && docker compose up -d` |
| Fedora SELinux | Add `:Z` to volume mounts: `av-data:/data:Z` |

---

## Links

- **Repository:** https://github.com/Luese19/av
- **Docker Hub:** `node:24-bookworm-slim` (base image)
- **Full Ubuntu Guide:** [DEPLOYMENT-UBUNTU.md](DEPLOYMENT-UBUNTU.md)
- **Full Docker Guide:** [DOCKER-DEPLOYMENT.md](DOCKER-DEPLOYMENT.md)

---

**Quick test after startup:**
```bash
curl -s http://localhost:3000/health
# {"status":"ok"} = success
```