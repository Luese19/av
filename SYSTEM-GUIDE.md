# Event Operations System Guide

## Purpose and access model

The application combines event scheduling, equipment checklists, condition scans, crew assignments, and an equipment register. Sign-in is required for all application APIs. Roles are enforced by the server; hiding a dashboard link is not the security boundary.

| Capability | User | Admin | Super Admin |
| --- | --- | --- | --- |
| View event list, details, and completed history | Yes | Yes | Yes |
| View equipment register | Read only | No | Yes |
| Scan equipment checklists | No | Only events assigned as Equipment Scan Personnel | Yes |
| Create/edit/delete events and kits | No | No | Yes |
| Manage equipment and crew | No | No | Yes |
| Manage accounts/roles | No | No | Yes |
| View exports and database backup | No | No | Yes |

An Admin can submit pre-load-in and post-load-out scans only for events whose Equipment Scan Personnel assignment matches that account. Completed events are read-only. A Super Admin can see and manage all records. User and Admin accounts can only read their own notifications; they cannot mark another user's notification read.

## Dashboard modules

### Events and event history

The Events page lists non-completed events. Use search, date range, room, and status filters to narrow the list; Super Admins can also filter by crew member or scan personnel. Event cards show status, checklist progress, and assigned crew. Select a card for the detailed event record and checklist.

Super Admins create events with name, optional organizer, date, function room, package, AV lead, on-call headcount, one or more crew assignments, setup/start/end times, initial status, and optional Equipment Scan Personnel. Setup cannot be later than event start; end must be after event start. The system warns and rejects overlapping assignments for the same crew member on the same date. Times are treated as venue-local clock times; no time zone is stored separately.

Statuses are Draft, Upcoming, In Progress, Completed, and Cancelled. The first pre-event scan advances Draft/Upcoming to In Progress. Completing all post-event scans marks an event Completed automatically; Super Admins can set any status from the event detail. Completed events appear in Event History. Deleting an event removes its checklist, scans, repair records, and event-specific notifications; this action cannot be undone without a database backup.

### Equipment

Users and Super Admins can browse equipment and open QR Gallery to view, download, or print QR labels for each active item. Super Admins can add, edit, archive, import, and export inventory and manage event checklists. Admin accounts do not have access to these pages. Equipment history links equipment to event scans and repairs.

### Crew

Super Admins can add and edit crew profiles (name, role, phone, and an optional PNG, JPEG, or WebP profile photo up to 5 MB) and deactivate a person for future assignment. A profile photo can be replaced or removed. Existing event assignments remain visible, including assignments to a now-inactive member. Crew are registry records, not sign-in accounts.

### Access

Super Admins can create accounts, assign roles, deactivate/reactivate accounts, or delete access. Passwords must be at least 12 characters. Deleting another user's access removes that user's login and clears their event scan-personnel assignments; historical scan attribution remains stored. A Super Admin cannot delete, deactivate, or demote their own account through the Access page.

### Notifications

The notification bell lists event assignment and status updates for the signed-in account. Scan and repair records retain their event-specific history.

### Exports and backups

Exports includes equipment, attention, and event CSV files. A Super Admin can download a consistent SQLite snapshot at `/api/admin/backup` or through the backup link in the exports area. This snapshot contains database records, not uploaded image files. Back up the configured uploads directory/volume separately.

## Setup and operations

1. Install the supported Node.js version (22 or later) and project dependencies (`npm install`).
2. Copy `.env.example` to `.env`, set unique secrets, configure `DB_PATH`, `UPLOAD_DIR`, and the initial Super Admin credentials as described in the example. Keep `.env` private and do not commit it.
3. Start with `npm start`; for local development use `npm run dev`. The database and schema upgrades are initialized automatically at startup. Keep the data directory persistent when deploying in a container.
4. Sign in using the configured initial Super Admin. Create individual named accounts from Access, assign only the role each person needs, and distribute initial passwords securely.
5. Create crew profiles and events, set an event kit, assign crew and an Admin scan operator, then have that Admin scan pre-event and post-event equipment.

The application stores event times as `HH:MM` values without a time-zone field. Enter them in the venue's local time. The event date is stored as `YYYY-MM-DD`.

## Backup and restore

Download a database snapshot regularly and copy it off the application host. Separately back up the directory configured by `UPLOAD_DIR` if equipment images must be recoverable. Before restoring, stop the server and copy the database and uploads directory to a safe location.

Restore procedure:

1. Stop the application so the active SQLite database is not being written.
2. Preserve the current database and uploads directory as a rollback copy.
3. Replace `DB_PATH` with the downloaded `.sqlite` snapshot (keep the configured path and filesystem permissions).
4. Restore the matching uploads backup to `UPLOAD_DIR` if images are needed.
5. Start the app and verify sign-in, event history, equipment, and images before removing the rollback copy.

SQLite uses WAL mode while running; use the application's backup download rather than copying only the live `.sqlite` file. A restore rewinds all records to the time that backup was created.

## Operational notes

- Keep at least one active Super Admin account. Do not share accounts; scan attribution depends on individual sign-in.
- Crew scheduling detects time overlap from setup through event end for events on the same calendar date. Events spanning midnight are not supported by this time model.
- Notifications are in-app only; the system does not send email or SMS.
- Deactivating crew does not erase assignment history. Deleting crew is intentionally replaced by deactivation.
- DB backup does not include `.env`, uploaded files, or deployment configuration. Preserve those separately and securely.
