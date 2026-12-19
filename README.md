# Marquis AV Inventory

A phone-friendly AV equipment register and event checklist. The Express server stores shared data in SQLite; the browser handles QR labels, camera scanning, checklists, and CSV downloads. Repeated scans are retained as separate timestamped records. Repairs are stored separately and linked to the event, item, and flagged scan.

## Run locally

Requirements: Node.js 22 or newer and npm.

```sh
cp .env.example .env
mkdir -p secrets
chmod 700 secrets
openssl rand -base64 36 > secrets/app_password
openssl rand -hex 32 > secrets/session_secret
chmod 600 .env secrets/app_password secrets/session_secret
npm install
npm test
npm start
```

Sign in at `http://localhost:3000` with the password in `secrets/app_password`. There is no built-in default password.

## Role permissions

The API enforces these permissions server-side. Navigation visibility is only a convenience; requests that are not allowed by this matrix receive `403`.

| Role | View | Create | Edit | Delete / archive |
| --- | --- | --- | --- | --- |
| User | Events, equipment register, categories, QR gallery, dashboard and own notifications | None | Mark own notifications read | None |
| Admin | User views, assigned event scanning and manager review queue | Equipment scans on events assigned to that Admin | Undo own latest scan on an assigned event; resolve discrepancies for assigned events; mark own notifications read | None |
| Super Admin | All application data, history, reports, exports and administration | Events, equipment, categories, users, crew, kits, scans and repairs | All supported records and event status | Events and equipment (archive), users, crew (deactivate) |

Only Super Admins can manage accounts and choose roles. The system prevents demoting, deactivating, or deleting the last active Super Admin account.

## Security controls

Database queries use bound parameters; dynamic `IN` lists are built only from fixed placeholders and have input-size limits. The API limits JSON and multipart request sizes, checks same-origin request metadata for writes, uses a signed HttpOnly session cookie, rate-limits failed sign-ins, and sends a Content Security Policy and other browser security headers. Production cookies are Secure and HSTS is enabled when `NODE_ENV=production`.

Deploy behind HTTPS, keep `APP_PASSWORD` and `SESSION_SECRET` in protected secret files, and restrict access to the SQLite database and upload directory to the service account. `trust proxy` is enabled for one trusted proxy in production; configure the app so untrusted clients cannot connect directly while spoofing proxy headers.

## Crew availability and scheduling

Super Admins link each Admin login to one crew profile from **Crew → Linked Admin account**. An Admin can then use **Availability** to set repeating weekday hours and date-specific available or unavailable exceptions. An unlinked Admin sees an explanation and must ask a Super Admin to link their profile.

Super Admins use **Availability** to review crew schedules and choose an event to staff. The assignment window runs from setup time through event end. The API rejects overlapping event assignments. Crew outside their recorded availability can be assigned only with a reason, which is stored on the event assignment and in the audit log. Events with missing scheduling times cannot be staffed. Assignments are locked after an event is completed or cancelled.

Availability dates and event times use `APP_TIME_ZONE` (defaults to `Asia/Manila`). The feature adds weekly rules and date exceptions per crew profile, and assignment metadata to `event_crew`. Existing installations receive these fields and tables through the normal startup migrations. Admin schedule API routes are `GET /api/availability/me`, `POST|PUT|DELETE /api/availability/me/rules`, and `POST|PUT|DELETE /api/availability/me/overrides`. Super Admin routes are `GET /api/admin/crew-availability`, `GET /api/admin/events/:eventId/crew-candidates`, and `PUT /api/events/:id/crew-assignments`.

## Deploy on Ubuntu

Follow these steps on a fresh Ubuntu server. Replace `YOUR_SERVER`, `YOUR_USER`, and `YOUR_DOMAIN` with your own values.

1. Point `YOUR_DOMAIN` to the server's public IP with a DNS A record (and AAAA if using IPv6). Allow inbound TCP ports 22, 80, and 443 in the cloud firewall.

2. Connect to the server and install Docker, Nginx, and Certbot:

   ```sh
   ssh YOUR_USER@YOUR_SERVER
   sudo apt update
   sudo apt install -y ca-certificates curl nginx certbot python3-certbot-nginx
   ```

   Install Docker Engine from its official Ubuntu repository:

   ```sh
   sudo install -m 0755 -d /etc/apt/keyrings
   sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
   sudo chmod a+r /etc/apt/keyrings/docker.asc
   . /etc/os-release
   DOCKER_CODENAME=${UBUNTU_CODENAME:-$VERSION_CODENAME}
   echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $DOCKER_CODENAME stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
   sudo apt-get update
   sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
   ```

   Enable services and prepare the project directory:

   ```sh
   sudo systemctl enable --now docker nginx
   sudo mkdir -p /opt/marquis-av
   sudo chown "$USER:$USER" /opt/marquis-av
   exit
   ```

3. From PowerShell on your computer, in the project folder, copy the app files to the server. This deliberately excludes `.env`, `secrets/`, `data/`, and `node_modules/`:

   ```powershell
   scp -r .\Dockerfile .\compose.yaml .\package.json .\package-lock.json .\.dockerignore .\.env.example .\README.md .\src .\public .\deploy YOUR_USER@YOUR_SERVER:/opt/marquis-av/
   ssh YOUR_USER@YOUR_SERVER
   cd /opt/marquis-av
   ```

4. Create production secrets on the server. These commands do not print the generated values:

   ```sh
   cp .env.example .env
   mkdir -p secrets
   chmod 700 secrets
   openssl rand -base64 36 > secrets/app_password
   openssl rand -hex 32 > secrets/session_secret
   chmod 600 .env secrets/app_password secrets/session_secret
   nano .env
   ```

   In `.env`, set `DOMAIN=YOUR_DOMAIN` and `ACME_EMAIL=YOUR_EMAIL`; keep the two `*_FILE` settings as provided. Save the app password in your password manager without pasting it into chat or source files.

5. Load the non-secret domain and email settings into the shell, then start the app:

   ```sh
   set -a
   . ./.env
   set +a
   sudo docker compose up -d --build app
   sudo docker compose ps
   sudo docker compose logs --tail=100 app
   curl -fsS http://127.0.0.1:3000/health
   ```

   Compose runs a short-lived permissions helper first, then publishes the app only on `127.0.0.1:3000` for Nginx.

6. Install the Nginx reverse-proxy site and set its server name:

   ```sh
   sudo cp deploy/nginx/av-inventory.conf /etc/nginx/sites-available/av-inventory
   sudo sed -i "s/inventory.example.com/${DOMAIN}/" /etc/nginx/sites-available/av-inventory
   sudo ln -sfn /etc/nginx/sites-available/av-inventory /etc/nginx/sites-enabled/av-inventory
   sudo nginx -t
   sudo systemctl reload nginx
   ```

7. Enable HTTPS and automatic certificate renewal:

   ```sh
   sudo certbot --nginx -d "$DOMAIN" --email "$ACME_EMAIL" --agree-tos --redirect
   sudo certbot renew --dry-run
   ```

8. Open `https://YOUR_DOMAIN` and sign in with the password saved in your password manager. Check the app and container status:

   ```sh
   curl -I "https://$DOMAIN"
   sudo docker compose ps
   ```

Nginx terminates HTTPS and proxies to the app on localhost. Port 3000 is not public. The app runs non-root with a read-only container filesystem; SQLite and equipment photos persist in the `av-data` Docker volume. Keep `.env`, `secrets/`, and `data/` private. Docker Compose 2.23 or newer is required for file-backed secrets.

## Backups and updates

Back up SQLite using its online backup API so the WAL is handled consistently:

```sh
sudo docker compose exec app node --input-type=module -e "import Database from 'better-sqlite3'; const db = new Database('/data/av-inventory.sqlite'); await db.backup('/data/av-inventory-backup.sqlite'); db.close();"
sudo docker compose cp app:/data/av-inventory-backup.sqlite ./av-inventory-backup.sqlite
```

Store the backup off the server and verify it periodically. To update, preserve the named volume and run `sudo docker compose up -d --build app` with the updated project. Do not run `sudo docker compose down -v`; that removes the database volume.

## Workflow

- Add equipment by name and category, with optional serial number, asset tag, and PNG/JPEG/WebP photo (up to 5 MB). Each unit receives its own ID (for example `AUD-001`). IDs are encoded in QR labels. Enter unique serial-numbered or tagged items one at a time; bulk additions can share an optional equipment photo.
- Create categories from the Equipment screen. Search the register by name, category, ID, serial, or asset tag; sort by name, category, ID, serial, tag, or last-used event.
- Create an event and add its kit by category, all equipment, ID, or by copying a previous event.
- Open PRE or POST and use the phone camera to scan each unit's unique QR label. The camera stays open for successive scans; a USB/Bluetooth scanner or equipment ID is also available. A registered item scanned outside the current kit is added automatically. Each scan records its timestamp and operator.
- POST is accepted only after that unit has a PRE deployment scan for the same event. Each returned unit records Good, Needs repair, or Faulty condition and updates its inventory status to Available.
- When an event is marked complete, deployed units without a return scan appear in the manager Review queue. Assigned Admins and Super Admins can record a resolution and audit note; no notification is sent. A late return scan is allowed for a completed event while the item is still outstanding.
- Use Undo last scan to remove the latest scan in the selected phase. It does not remove the item from the kit.
- Log repairs from issue-flagged items. Repair records capture technician, time, issue, work, and whether attention is still needed.
- Equipment history shows previous event scans and repairs. Event, register, and needs-attention CSV downloads are available in the app.

## Notes

- The shared password protects all inventory access; this initial version does not provide individual user accounts or per-user scan attribution.
- Equipment photos and the SQLite database are both stored beneath the persistent data directory used by Docker Compose.
- QR generation and fallback camera decoding are served locally from npm dependencies. Camera scanning requires HTTPS (provided by Nginx and Certbot in production) or localhost.
- `npm test` covers database ID allocation, repeated scans, login enforcement, event/repair flows, undo, and CSV endpoints. Before any live event, test the camera on the actual phone and browser and print/scan a sample label.
