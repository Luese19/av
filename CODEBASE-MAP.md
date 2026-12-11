# AV Event Inventory: Technical Documentation

## 1. System overview

AV Event Inventory is a single-process web application for managing audio/visual equipment and the equipment kits used at events. It combines a browser-based single-page interface with an Express API and a local SQLite database. Users sign in with one shared password. The application supports equipment registration and import, event kit planning, pre-event and post-event scans, repair notes, inventory history, CSV exports, QR labels, discrepancy tracking, and operational alerts.

The server owns the application rules and persistence. The browser uses JSON and multipart HTTP requests to `/api/*`; it does not connect to SQLite directly. Express serves the files in `public/` and two browser-side QR libraries from installed dependencies. SQLite and uploaded equipment photos are persistent runtime data, normally mounted at `/data` in the Compose deployment.

## 2. Runtime architecture and request flow

1. `src/server.js` reads configuration and authentication secrets, creates data directories, opens SQLite, builds the Express app, and starts the HTTP listener.
2. `src/database.js` creates or upgrades the SQLite schema and supplies equipment ID helpers.
3. `src/app.js` configures sessions, authentication, upload handling, API routes, static asset delivery, and centralized error responses.
4. `public/index.html`, `public/app.js`, and `public/styles.css` implement the user interface. The frontend calls authenticated API routes through a shared `api()` helper and renders returned data.
5. SQLite stores inventory, events, scans, repair records, audit data, alerts, and discrepancy records. Photo binaries are stored separately in the upload directory; the database stores their generated filenames.

```text
Browser
  ├── static UI and vendor QR scripts ──> Express static middleware
  └── /api/* JSON or multipart requests ──> authentication/session middleware
                                             ├── route logic ──> SQLite
                                             └── photo routes ──> upload directory
```

## 3. Repository directory map

The map covers the application repository and its runtime data locations. It omits the contents of `.git/` and `node_modules/`, which are Git internals and installed third-party packages rather than application source. Secret values and generated database contents are deliberately not listed.

```text
.
├── .dockerignore
├── .env                         # Local runtime configuration; private, do not commit
├── .env.example                 # Safe configuration template
├── .gitignore
├── CODEBASE-MAP.md              # This document
├── Dockerfile
├── EXCEL-IMPORT.md              # Workbook requirements and import behavior
├── compose.yaml                 # Container service, secrets, and persistent volume
├── package.json                 # Package metadata, scripts, dependencies
├── package-lock.json            # Locked npm dependency graph
├── deploy/
│   └── nginx/
│       └── av-inventory.conf    # Reverse proxy example
├── public/
│   ├── app.js                   # Browser application and UI interactions
│   ├── index.html               # Single-page app shell and dialog containers
│   ├── marquis_logo_gold_background.png
│   ├── marquis_logo_transparent_cream.png
│   ├── marquis_logo_transparent_gold.png
│   └── styles.css               # Layout, responsive, theme, and print styles
├── src/
│   ├── app.js                   # Express application, API, auth, and upload logic
│   ├── database.js              # SQLite schema, upgrades, and ID generation
│   ├── excel-import.js          # Excel workbook parser and row validation
│   ├── rotate-secrets.js        # Secret generation and env-file update utility
│   └── server.js                # Process entry point and graceful shutdown
├── test/
│   ├── app.test.js              # HTTP/API integration tests
│   ├── database.test.js         # Schema and ID-generation tests
│   └── deployment.test.js       # Startup and secret-rotation tests
├── data/                        # Runtime persistence (ignored by Git and Docker build)
│   ├── av-inventory.sqlite      # SQLite database (created on startup)
│   ├── av-inventory.sqlite-shm  # SQLite WAL shared-memory sidecar, when present
│   ├── av-inventory.sqlite-wal  # SQLite write-ahead log sidecar, when present
│   ├── uploads/                 # Equipment image files
│   └── *.log                    # Local diagnostic logs, when configured
├── secrets/                     # Local secret files; ignored and excluded from build
│   ├── app_password             # Shared application password
│   └── session_secret           # Cookie session signing key
├── .kilo/                       # Local agent/tool workspace metadata and plans
├── .vscode/                     # Editor-specific settings
└── node_modules/                # Installed npm packages (generated; not source)
```

`data/` and `secrets/` are operational paths rather than distributable project assets. Their exact contents vary by installation. Compose stores persistent data in the named `av-data` volume and mounts the two credentials as runtime secrets. `.kilo/` and `.vscode/` support local tooling and do not participate in the server runtime.

## 4. File-by-file and folder breakdown

### Repository root

| Path | Purpose and behavior |
|---|---|
| `package.json` | Defines the private ESM package, Node.js `>=22` engine, startup/watch/secret-rotation/test scripts, runtime dependencies, and `supertest` development dependency. `start` and `dev` load `.env` when available. |
| `package-lock.json` | Pins the full npm dependency tree used by `npm ci`, including transitive packages. |
| `.env.example` | Template for deployment domain, certificate contact, and paths to the two secret files. It contains placeholders, not credentials. |
| `.env` | Instance-specific environment values loaded by the start script. It is ignored by Git and must be treated as private. |
| `.gitignore` | Excludes environment files, secrets, generated data and SQLite files, dependencies, and OS metadata from version control. |
| `.dockerignore` | Keeps Git metadata, Kilo/editor data, local data, secrets, tests, and installed dependencies out of the Docker build context. |
| `Dockerfile` | Builds a Node 24 slim image, installs production dependencies with `npm ci`, copies server and public source, runs as the unprivileged `node` user, and sets container defaults for persistent data. |
| `compose.yaml` | Defines a one-shot volume ownership initializer and the application service. The app runs read-only with dropped capabilities, no-new-privileges, a health check, mounted data and Docker secrets, and a loopback-only port binding. |
| `EXCEL-IMPORT.md` | User/maintainer reference for workbook structure, recognized columns, row validation, and import errors. |
| `CODEBASE-MAP.md` | System overview, repository map, implementation details, API surface, persistence model, and operating notes. |

### `src/` — server-side application

| Path | Purpose and behavior |
|---|---|
| `src/server.js` | Startup orchestration. Reads `APP_PASSWORD` and `SESSION_SECRET` from `*_FILE` paths when configured, otherwise from environment values; enforces minimum secret lengths; resolves `DB_PATH` and `UPLOAD_DIR`; creates their parent directories; constructs the database and Express app; binds `PORT`/`HOST`; and closes the server/database on SIGTERM or SIGINT. In production the default bind is `0.0.0.0`; otherwise it is `127.0.0.1`. |
| `src/app.js` | Main HTTP application. Sets JSON and signed-cookie session middleware, exposes health/login/session/logout routes, applies authentication to `/api`, implements inventory/event/report/import/QR/repair/admin endpoints, validates and stores equipment images, serves static frontend and QR vendor assets, and maps upload/validation/unhandled errors to HTTP responses. It exports `createApp()` so tests can construct an isolated app. |
| `src/database.js` | Opens `better-sqlite3`, enables WAL and foreign keys, creates tables and indexes, performs additive column migrations for older databases, seeds categories from existing equipment, and creates uniqueness constraints for serial numbers, asset tags, and scan idempotency keys. Also exports `categoryPrefix()`, `nextEquipmentId()`, and `closeDatabase()`. |
| `src/excel-import.js` | Loads the first worksheet with ExcelJS; maps case/punctuation-insensitive headers and documented aliases to equipment fields; requires Name and Category columns; skips blank rows; returns valid records and row-numbered validation errors, capped at 5,000 populated data rows. |
| `src/rotate-secrets.js` | Generates fresh random password and session-signing secret files under a `secrets/` directory relative to the selected `.env`, removes literal secret assignments from that env file, writes file-path assignments, applies restrictive POSIX modes where supported, and avoids printing secret values. Run via `npm run rotate:secrets -- [env-file]`. |

### `public/` — browser application and assets

| Path | Purpose and behavior |
|---|---|
| `public/index.html` | Defines login and authenticated app shells; navigation for Events, Equipment, Event History, Exports, and QR Gallery; theme/logout controls; dynamically populated view regions; general and camera dialogs; and print area. Loads QR generation/decoding scripts and the module frontend. |
| `public/app.js` | Browser-side application. Provides HTML escaping, date formatting, API/session handling, theme preferences, view rendering, event/equipment/QR gallery data loading, modal forms, camera QR scanning, scan submission, label/event printing, CSV export links, and delegated click/submit/input/change handlers. `boot()` checks session state before rendering the sign-in or app view. |
| `public/styles.css` | Application visual system: colors, typography, responsive navigation and layouts, forms, cards, tables, status indicators, dialogs, light/dark themes, and print-specific rules. |
| `public/marquis_logo_gold_background.png` | Brand artwork with gold background for contexts that need a solid field. |
| `public/marquis_logo_transparent_cream.png` | Transparent cream logo variant. |
| `public/marquis_logo_transparent_gold.png` | Transparent gold logo used by the app shell and favicon. |

The QR browser scripts are not checked into `public/`; Express maps `/vendor/qrcode-generator` and `/vendor/jsqr` to distributions installed under `node_modules/`.

### `deploy/`

| Path | Purpose and behavior |
|---|---|
| `deploy/nginx/av-inventory.conf` | Example Nginx virtual host. Sets upload size and common security headers, proxies requests to a local upstream, and forwards host, client, and protocol headers. The sample currently uses upstream port `4000`; adjust it to match the deployment listener (Compose publishes the container on host port `3000` by default). |

### `test/`

| Path | Purpose and behavior |
|---|---|
| `test/app.test.js` | Integration tests for the Express API and user flows, including auth, equipment/event management, scans, imports, exports, media access, QR gallery behavior, and validation. Uses Node's test runner and Supertest. |
| `test/database.test.js` | Tests category-based ID prefixes and sequencing, repeated scan storage, and schema migration/category seeding from a legacy database. |
| `test/deployment.test.js` | Exercises secret rotation using temporary files and verifies that startup fails clearly when required authentication secrets are absent. |

### Runtime and local tooling directories

| Path | Purpose and behavior |
|---|---|
| `data/` | Local persistent state. Contains the SQLite database and its optional WAL sidecars, generated uploads, and possibly local logs. Do not use this directory as source control or image content. The application creates the database parent and upload directory at startup. |
| `data/uploads/` | Generated equipment image files named with UUIDs and a verified `.jpg`, `.png`, or `.webp` extension. Images are limited to 5 MiB and require an authenticated session to retrieve. |
| `secrets/` | Local files for credentials consumed by the server or Compose. The directory and contents are ignored/excluded from version control/build context. |
| `.kilo/` | Local Kilo/agent metadata, plans, and worktree references. Not imported by application code. |
| `.vscode/` | Editor settings. Not imported by application code. |
| `node_modules/` | npm-installed runtime and development libraries. Regenerated from package manifests; not maintained as application source. |

## 5. Backend API surface

All API paths below are mounted by `src/app.js`. `/health`, `/api/session`, `/api/login`, and `/api/logout` are available without an authenticated session. The remaining `/api/*` routes require the shared-password session cookie. Equipment media under `/media/:filename` is also protected.

| Area | Routes | Responsibility |
|---|---|---|
| Health and session | `GET /health`, `GET /api/session`, `POST /api/login`, `POST /api/logout` | Health check, session status, password sign-in, and sign-out. |
| Categories | `GET /api/categories`, `POST /api/categories` | List and add case-insensitive unique inventory categories. |
| Equipment | `GET /api/equipment`, `POST /api/equipment`, `PUT /api/equipment/:id`, `DELETE /api/equipment/:id`, `GET /api/equipment/:id/history` | Search/paginate inventory, create one or more untagged units, edit metadata/photo, delete or archive referenced items, and combine scan/repair history. |
| Events and kits | `GET /api/events`, `POST /api/events`, `PUT /api/events/:id`, `POST /api/events/:id/complete`, `GET /api/events/:id`, `POST /api/events/:id/kit`, `DELETE /api/events/:id` | Create and update events, mark completion, read event detail/checklist, build a kit from IDs/all inventory/copied event, and delete events. |
| Event scans and repairs | `POST /api/events/:id/scans`, `DELETE /api/events/:id/scans/latest`, `POST /api/events/:id/repairs` | Record pre/post scans and conditions, undo the latest scan for a phase, and record repair work/attention state. |
| Event discrepancy and exports | `GET /api/events/:id/discrepancies`, `POST /api/events/:id/discrepancies/:discrepancyId/resolve`, `GET /api/events/:id/export.csv` | Review unresolved missing scans, resolve a discrepancy, and export an event checklist/history as CSV. |
| Reports | `GET /api/reports/attention.csv`, `GET /api/equipment/export.csv` | Export attention/repair information and the equipment register as CSV. CSV cells are quoted and formula-like values are prefixed to reduce spreadsheet formula injection risk. |
| Alerts and administration | `GET /api/alerts`, `POST /api/alerts/:id/acknowledge`, `GET /api/admin/integrity` | List and acknowledge open alerts and report several database consistency checks. |
| Import and QR | `POST /api/equipment/import`, `GET /api/qr/gallery` | Import an Excel workbook and retrieve searchable/paginated active equipment for QR label generation. |
| Media | `GET /media/:filename` | Serve an uploaded photo only when its filename matches the generated UUID and supported extension format. |

The API responds with JSON for application routes and CSV attachments for export routes. Unknown API paths return JSON 404s. Upload and validation errors are normalized by the final error middleware.

## 6. Persistence model

`createDatabase()` creates and incrementally upgrades the following tables. Foreign keys are enabled; event-owned child data cascades when an event is deleted. Equipment referenced by event items, scans, or repairs is archived by the delete route to preserve history.

| Table | Role and notable fields |
|---|---|
| `equipment` | Inventory master. Uses generated text ID, name/category, serial and asset tags, photo filename, company/asset type/model/department/assignee/location/purchase/condition/status metadata, and archived flag. Non-empty serial numbers and asset tags are unique. |
| `categories` | Case-insensitive category names and creation timestamps. Existing equipment categories are inserted during database initialization. |
| `id_sequences` | Next integer per category prefix, used to create IDs such as `AUD-001`. Multiword categories use initials (up to three); a single-word category uses its first three alphanumeric characters. |
| `events` | Event name/date and creation time, staffing/client/room metadata, and completion state/timestamp. |
| `event_items` | Many-to-many link between events and equipment, with `added_at`; the `(event_id, equipment_id)` pair is the primary key. |
| `scans` | Timestamped pre/post inventory scan records, issue/note/condition fields, and optional idempotency key. Repeated scans remain separate records. |
| `repairs` | Repair history linked to event and equipment, optionally tied to a source scan, with repairer, issue, work performed, and attention flag. |
| `audit_log` | Generic event/equipment action details and timestamps. Nullable foreign keys become null when referenced records are deleted. |
| `scan_discrepancies` | Missing expected scans by event, item, and phase, plus detection/resolution metadata. |
| `alerts` | Event-scoped or global notifications with severity and acknowledgement metadata. |

Indexes support event/phase scan lookups, equipment history, event lists, repairs, audit logs, discrepancies, and alerts. Database schema upgrades are additive column checks performed at startup rather than a separate migration command.

## 7. Frontend behavior

The HTML supplies persistent structural elements; `public/app.js` fills view sections dynamically. Navigation switches between event, equipment, report, and QR gallery views. Event detail includes kit/checklist and scan flows. Equipment views support browsing, editing, history, and import. The shared API helper handles JSON requests and authentication failures. QR generation builds printable labels, while the camera dialog decodes QR frames through `jsQR`; the QR generation library is `qrcode-generator`. CSS includes responsive layouts, persisted theme presentation, modal/camera treatment, and print layouts for labels and event documents.

## 8. Configuration and deployment

| Variable | Default / source | Meaning |
|---|---|---|
| `NODE_ENV` | Unset locally; `production` in container | Enables production cookie and proxy behavior. |
| `APP_PASSWORD` / `APP_PASSWORD_FILE` | Required; minimum 16 characters | Shared sign-in password, read directly or from a file. When both are supplied, the file is tried first and the environment value is the fallback if file reading fails. |
| `SESSION_SECRET` / `SESSION_SECRET_FILE` | Required; minimum 32 characters | Cookie session signing key, with file-first behavior like the password. |
| `DB_PATH` | `./data/av-inventory.sqlite`; `/data/av-inventory.sqlite` in container | SQLite database path. |
| `UPLOAD_DIR` | `./data/uploads`; `/data/uploads` in container | Directory for uploaded image files. |
| `PORT` | `3000` | HTTP listen port. |
| `HOST` | `127.0.0.1` locally; `0.0.0.0` in production | HTTP bind address. |

For local use, install dependencies and configure the required secrets before `npm start`; `npm run dev` runs Node watch mode. `npm test` uses Node's built-in test runner. For container deployment, Compose builds the image, initializes the named volume ownership, mounts it at `/data`, and supplies secret files. The application exposes `/health` for its container health check. The Nginx example is a separate reverse-proxy configuration and its upstream port should agree with the chosen host-side application port.

## 9. Security and operational notes

- All API endpoints that access application data require a signed, HTTP-only, same-site session cookie. The cookie is marked `Secure` in production.
- Password comparison uses `timingSafeEqual` after verifying equal buffer lengths. This is a single shared account model, not per-user authorization.
- JSON bodies are capped at 32 KiB. Image uploads allow one file up to 5 MiB and validate file content type from its bytes rather than trusting its supplied filename/MIME header.
- Photos are stored under UUID filenames, and the media handler only accepts the expected UUID/extension pattern.
- SQLite uses write-ahead logging and foreign-key enforcement. Keep the database and its WAL sidecars together when backing up a live local database; for Compose, preserve the `av-data` volume.
- Secret rotation changes secret files and rewrites the selected env file. Back up deployment configuration securely and restart the service after rotation so new values are loaded.
- The container runs as a non-root user with a read-only root filesystem; `/data` is the writable persistent mount and `/tmp` is a restricted tmpfs.

## 10. Supporting documentation

- `EXCEL-IMPORT.md` contains the focused Excel workbook/import contract, including recognized field aliases and row rules.
- This file is the repository-level implementation map. Keep it updated when adding source files, API areas, persistent tables, or deployment components.
