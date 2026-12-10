# QR Gallery Feature Specification

Marquis AV Inventory — Session QR Code Preview Gallery

## 1. Overview

Add a **QR Gallery** view that lets users preview every QR code generated for equipment in the current session. Each equipment record in the register has a QR label (its equipment ID encoded as a QR code, generated client-side by the existing `qrcode-generator` library). The gallery renders these QR codes as a browsable dashboard with equipment metadata, search, print, and per-item download actions.

This feature does not introduce a new persisted asset type: QR codes are deterministically derived from equipment IDs, so the gallery reads from the existing `equipment` table and renders codes on demand. "Current session" is interpreted as all active (non-archived) equipment records present in the register during the signed-in session.

## 2. Goals

- One-tap navigation from the topbar to a full-bleed gallery of all session QR codes.
- Each card shows the QR preview, equipment ID, name, category, and optional photo.
- Search/filter the gallery by ID, name, or category.
- Print all QR labels on one sheet (mirrors existing `printLabels()` output).
- Download an individual QR code as SVG/PNG.
- Respect the existing light/dark theme and mobile layout.
- No server-side storage of generated QR images (codes are generated client-side from stable equipment IDs).
- Full test coverage for the new API endpoint.

## 3. Non-goals

- Persisting rendered QR images to disk or database.
- User-level "generated during this session" audit trail beyond the equipment register.
- Editing equipment from the gallery (use the Equipment view).
- Batch regeneration of QR codes for already-printed labels.

## 4. Data structure

No new database table is required. The gallery consumes the existing `equipment` table (see `src/database.js:13`).

Fields exposed by the new gallery endpoint:

| Field | Type | Source | Notes |
|---|---|---|---|
| `id` | TEXT | `equipment.id` | Encoded in the QR code |
| `name` | TEXT | `equipment.name` | Displayed on card |
| `category` | TEXT | `equipment.category` | Displayed and filterable |
| `image_filename` | TEXT | `equipment.image_filename` | Optional photo thumbnail served via `/media/:filename` |
| `archived` | INTEGER | `equipment.archived` | Excluded when `1` |

Query (in `src/app.js`):

```sql
SELECT id, name, category, image_filename
FROM equipment
WHERE archived = 0
ORDER BY category, name, id
```

### 4.1 Client-side state

Added to `state` in `public/app.js`:

```js
qrGallery: [],       // array of { id, name, category, image_filename }
qrGalleryFilter: '', // current search text
```

No persistence to `localStorage`; the gallery reloads from the API whenever the view is opened.

## 5. API

### `GET /api/qr/gallery`

- Auth: required (all `/api` routes are behind `requireAuthenticated`).
- Response: `200 OK` JSON `{ qrGallery: [ { id, name, category, image_filename }, ... ], total, limit, offset, hasMore }`.
- Pagination: optional `limit` (max 200) and `offset` query params, consistent with `/api/equipment`.
- Search: optional `search` query param matching `id`, `name`, or `category` (case-insensitive substring).

Route placement: alphabetically near other equipment routes, before the catch-all 404 at `src/app.js:640`.

## 6. UI/UX design

### 6.1 Navigation

Add a nav button to `.main-nav` in `public/index.html`:

```html
<button class="nav-button" data-view="qrgallery">QR Gallery</button>
```

Placed after Equipment, before Event History. `showView()` already handles arbitrary `data-view` values by showing `${view}View`, so no router change is needed beyond registering the view and adding a branch in the click handler.

### 6.2 View shell

New section in `<main id="mainContent">`:

```html
<section id="qrGalleryView" class="view" hidden></section>
```

Page head:
- Eyebrow: `QR Gallery / 04`
- H1: `QR Codes`
- Right side: date + count chip (`<total> codes`)

Empty state:
- Heading: `No QR codes yet`
- Body: `Add equipment on the Equipment screen to generate QR codes.`
- Button: `Go to Equipment` (sets view to `equipment`)

### 6.3 Gallery grid

Responsive CSS grid: `repeat(auto-fill, minmax(170px, 1fr))`, gap `12px`.

Each card (`article.qr-card`):
- QR code SVG (128×128 module block, rendered via `window.qrcode(0, 'M')` → `createSvgTag`)
- Equipment ID (monospace-ish, bold, `item-id` style)
- Name (truncated with `overflow-wrap: anywhere`)
- Category (muted chip)
- Optional photo thumbnail (`/media/:filename`, 44×44 cover, falls back to `AV` glyph like equipment rows)
- Footer actions: `↓ SVG` download button

Card hover: border-top color shifts to orange, subtle shadow (mirrors `.event-card`).

### 6.4 Search

An `<input type="search">` in the page head toolbar filters `state.qrGallery` client-side by `id`, `name`, or `category` and re-renders. Debounced via the existing `input` listener pattern (immediate re-render is fine for small registers).

### 6.5 Print all

`Print all` button reuses `printLabels()` logic (renders to `#printArea` and calls `window.print()`), so gallery print output is identical to the Equipment view label sheet.

### 6.6 Download individual QR

Clicking the per-card download button generates an SVG data URI and triggers a download named `<id>.svg`. Falls back gracefully if `window.qrcode` is unavailable (notify).

### 6.7 Theme & mobile

- Inherits CSS custom properties (`--ink`, `--paper`, `--line`, etc.) so light/dark themes work automatically.
- Mobile (<780px): grid collapses to single column; card stacks name/category below QR; toolbar wraps.
- No new top-level color tokens required.

## 7. Front-end logic

### 7.1 `loadQRGallery()`

```js
async function loadQRGallery() {
  try {
    const response = await api('/api/qr/gallery');
    state.qrGallery = response.qrGallery || response;
    if (state.view === 'qrgallery') renderQRGallery();
  } catch (error) { notify(error.message); }
}
```

Called from `showView()` when `view === 'qrgallery'`.

### 7.2 `renderQRGallery(filter = '')`

Builds the gallery HTML from `state.qrGallery` filtered by `state.qrGalleryFilter`. For each item generates the QR SVG inline via `window.qrcode`. Escapes all user-facing text with `escapeHTML`.

### 7.3 Event handling

Extend the existing document `click` listener:
- `target.dataset.view === 'qrgallery'` → `showView('qrgallery')`
- `target.hasAttribute('data-download-qr')` → download SVG for `target.dataset.qrId`
- `target.hasAttribute('data-print-qr')` → `printLabels()`
- Empty-state "Go to Equipment" → `showView('equipment')`

Extend the `input` listener for a gallery search input (`#qrGallerySearch`) → re-render with filter.

### 7.4 QR generation helper

Reuse the pattern from `printLabels()` (`public/app.js:340`):

```js
const qr = window.qrcode(0, 'M');
qr.addData(item.id);
qr.make();
qr.createSvgTag(4, 0)
```

Guard: `if (!window.qrcode) return notify('QR label library did not load.');`

## 8. CSS (public/styles.css)

New rules appended near the reports/equipment section:

```css
.qr-gallery-head { ... toolbar with search + count ... }
.qr-gallery-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
.qr-card { ... border, padding, qr svg centered, id, name, category ... }
.qr-card svg { width: 100%; height: auto; display: block; margin: 0 auto 8px; }
.qr-actions { ... download button ... }
```

Plus a mobile media query stacking the card contents.

No theme-token additions needed.

## 9. Testing

Add to `test/app.test.js`:

1. `GET /api/qr/gallery` requires authentication (401 without session).
2. Authenticated request returns all active equipment with `id`, `name`, `category`; archived items excluded.
3. `search` query filters results case-insensitively.
4. Pagination `limit`/`offset` respected.
5. Response shape includes `total`, `limit`, `offset`, `hasMore`.

Tests reuse the existing `agent` (authenticated supertest agent) and equipment-creation pattern from the bulk-equipment test.

## 10. Implementation plan (order of work)

1. Write SPEC.md (this document).
2. Add `GET /api/qr/gallery` route in `src/app.js` (after `/api/equipment` routes, before the catch-all 404).
3. Add nav button + `qrGalleryView` section in `public/index.html`.
4. Add state field, `loadQRGallery()`, `renderQRGallery()`, QR helper, click/input handlers in `public/app.js`; wire into `showView()`.
5. Add CSS in `public/styles.css`.
6. Add tests in `test/app.test.js`.
7. Run `npm test` and verify all tests pass.

## 11. Risks & mitigations

| Risk | Mitigation |
|---|---|
| `window.qrcode` not loaded when gallery opens | Guard with notification; library is loaded defer in index.html so available after boot |
| Large registers slow client-side QR rendering | Pagination (max 200) + SVG generation is cheap; acceptable for register scale |
| Archived equipment still shows | Endpoint filters `archived = 0`; gallery never displays archived items |
| Duplicate QR codes across sessions | QR is derived from stable equipment ID, so identical IDs render identical codes — intended behavior |

## 12. Success criteria

- `npm test` passes including new gallery endpoint tests.
- Nav button "QR Gallery" opens a view showing one card per active equipment item.
- Each card renders a scannable QR code encoding the equipment ID.
- Search filters the gallery; print/download actions work.
- Light/dark theme and mobile layout render without regressions.
