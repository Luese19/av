const state = {
  view: 'events',
  showCompletedOnly: false,
  showHistory: false,
  events: [],
  equipment: [],
  equipmentTotal: 0,
  currentEventId: null,
  eventDetail: null,
  phase: 'pre',
  categories: [],
  theme: (() => {
    try { return localStorage.getItem('marquis-theme') === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  })(),
  equipmentSort: 'name',
  equipmentSortDirection: 'asc',
  toastTimer: null,
  cameraStream: null,
  cameraFrame: null,
  cameraDetector: null,
  repairSource: null,
  qrGallery: [],
  qrGalleryTotal: 0,
  qrGalleryFilter: ''
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const prettyTime = (value) => value ? new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Not scanned';
const prettyDate = (value) => value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';
const localDateValue = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

async function api(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.body && !isFormData ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    body: options.body ? (isFormData ? options.body : JSON.stringify(options.body)) : undefined
  });
  const type = response.headers.get('content-type') || '';
  const body = type.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) throw new Error(body?.error || `Request failed (${response.status}).`);
  return body;
}

function notify(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove('visible'), 2600);
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  const isDark = theme === 'dark';
  const nextTheme = isDark ? 'light' : 'dark';
  const label = `Switch to ${nextTheme} theme`;
  $$('[data-theme-toggle]').forEach((button) => {
    button.textContent = isDark ? '☀' : '☾';
    button.setAttribute('aria-label', label);
    button.title = label;
  });
  const themeColor = $('meta[name="theme-color"]');
  if (themeColor) themeColor.content = isDark ? '#101715' : '#182322';
}

function showView(view) {
  state.view = view;
  state.currentEventId = null;
  $$('.view').forEach((section) => { section.hidden = section.id !== `${view}View`; });
  $$('.nav-button').forEach((button) => {
    const isHistoryBtn = button.hasAttribute('data-history');
    const matchesView = button.dataset.view === view;
    const matchesHistory = matchesView && isHistoryBtn === state.showHistory;
    button.classList.toggle('active', matchesHistory);
  });
  if (view === 'events') loadEvents(state.showHistory);
  if (view === 'equipment') loadEquipment();
  if (view === 'reports') renderReports();
  if (view === 'qrgallery') loadQRGallery();
}

async function loadEvents(completed = false) {
  try {
    const response = await api(`/api/events${completed ? '?completed=1' : ''}`);
    state.events = response.events || response; // backward compat
    if (state.currentEventId) await loadEventDetail(state.currentEventId);
    else renderEvents();
  } catch (error) { notify(error.message); }
}

async function loadEquipment() {
  try {
    const collected = [];
    let offset = 0;
    let total = 0;
    while (true) {
      const res = await api(`/api/equipment?limit=200&offset=${offset}`);
      const items = res.equipment || res || [];
      collected.push(...items);
      total = typeof res.total === 'number' ? res.total : collected.length;
      if (!res.hasMore) break;
      offset += items.length || 200;
      if (offset >= total) break;
    }
    state.equipment = collected;
    state.equipmentTotal = total || collected.length;
    const categories = await api('/api/categories');
    state.categories = categories;
    if (state.view === 'equipment') renderEquipment();
    if (state.currentEventId) renderEventDetail();
  } catch (error) { notify(error.message); }
}

async function loadQRGallery() {
  try {
    const collected = [];
    let offset = 0;
    let total = 0;
    while (true) {
      const res = await api(`/api/qr/gallery?limit=200&offset=${offset}`);
      const items = res.qrGallery || res || [];
      collected.push(...items);
      total = typeof res.total === 'number' ? res.total : collected.length;
      if (!res.hasMore) break;
      offset += items.length || 200;
      if (offset >= total) break;
    }
    state.qrGallery = collected;
    state.qrGalleryTotal = total || collected.length;
    if (state.view === 'qrgallery') renderQRGallery();
  } catch (error) { notify(error.message); }
}

function qrSvg(itemId) {
  if (!window.qrcode) return null;
  const qr = window.qrcode(0, 'M');
  qr.addData(itemId);
  qr.make();
  return qr.createSvgTag(4, 0);
}

function renderQRGallery(filter = '') {
  const visible = state.qrGallery
    .filter((item) => `${item.id} ${item.name} ${item.category}`.toLowerCase().includes(filter.toLowerCase()));
  const cards = visible.map((item) => {
    const svg = qrSvg(item.id) || '';
    const photo = item.image_filename ? `<img src="/media/${escapeHTML(item.image_filename)}" alt="${escapeHTML(item.name)}" class="qr-card-photo" loading="lazy">` : '<span class="qr-card-photo">AV</span>';
    return `<article class="qr-card">
      <div class="qr-card-code">${svg}</div>
      <span class="item-id">${escapeHTML(item.id)}</span>
      <strong class="qr-card-name">${escapeHTML(item.name)}</strong>
      <span class="qr-card-category">${escapeHTML(item.category)}</span>
      <div class="qr-card-photo-wrap">${photo}</div>
      <button class="qr-card-download" data-download-qr="${escapeHTML(item.id)}" type="button" title="Download ${escapeHTML(item.id)}.svg">↓ SVG</button>
    </article>`;
  }).join('');
  $('#qrgalleryView').innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">QR Gallery / 04</p>
        <h1>QR Codes</h1>
        <div class="event-meta"><span><b>${visible.length}</b> of ${state.qrGalleryTotal} codes</span></div>
      </div>
      <div class="event-toolbar">
        <input id="qrGallerySearch" type="search" value="${escapeHTML(filter)}" placeholder="Search ID, name, or category" aria-label="Search QR gallery">
        <button class="button button-dark" data-print-qr type="button">Print all</button>
      </div>
    </div>
    ${visible.length ? `<div class="qr-gallery-grid">${cards}</div>` : `<div class="empty-state"><strong>No QR codes yet.</strong><p class="muted">Add equipment on the Equipment screen to generate QR codes.</p><button class="button button-primary" data-view="equipment" type="button">Go to Equipment</button></div>`}`;
}

async function loadEventDetail(eventId) {
  try {
    state.currentEventId = eventId;
    state.eventDetail = await api(`/api/events/${encodeURIComponent(eventId)}`);
    renderEventDetail();
  } catch (error) { notify(error.message); }
}

function renderEvents() {
  const target = $('#eventsView');
  target.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">Show operations / 01</p><h1>Events</h1></div><div class="page-date">${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</div></div>
    ${!state.showHistory ? `
    <form id="eventCreateForm" class="event-create">
      <div class="field"><label for="eventName">Event name</label><input id="eventName" name="name" maxlength="160" placeholder="e.g. North Hall Gala" required></div>
      <div class="field"><label for="eventDate">Event date</label><input id="eventDate" name="date" type="date" value="${localDateValue()}" required></div>
      <div class="field"><label for="onCallNames">On-call person names</label><input id="onCallNames" name="onCallNames" maxlength="500" placeholder="e.g. Jane, John"></div>
      <div class="field"><label for="onCallCount">On-call persons (count)</label><input id="onCallCount" name="onCallCount" type="number" min="0" value="0"></div>
      <div class="field"><label for="clientPackage">Client package</label><input id="clientPackage" name="clientPackage" maxlength="160" placeholder="e.g. Premium AV"></div>
      <div class="field"><label for="functionRoom">Function room used</label><input id="functionRoom" name="functionRoom" maxlength="160" placeholder="e.g. Grand Ballroom"></div>
      <button class="button button-primary" type="submit">＋ Create event</button>
    </form>` : ''}
    <div class="event-grid">
      ${ (state.showCompletedOnly ? state.events.filter(e => e.kit_count > 0 && e.post_count >= e.kit_count) : state.events).map((event) => `
        <button class="event-card" data-open-event="${escapeHTML(event.id)}" type="button">
          <div class="event-card-top"><div><p class="eyebrow">${escapeHTML(prettyDate(state.showHistory ? (event.completed_at || event.event_date) : event.event_date))}</p><h2>${escapeHTML(event.name)}</h2></div><span class="status-chip">${event.kit_count} items</span></div>
          <div class="event-stats"><span><b>${event.pre_count}/${event.kit_count}</b>Pre scanned</span><span><b>${event.post_count}/${event.kit_count}</b>Post scanned</span></div>
        </button>`).join('')}</div>`;
}

function kitSelectOptions() {
  return state.events.filter((event) => event.id !== state.currentEventId)
    .map((event) => `<option value="${escapeHTML(event.id)}">${escapeHTML(event.name)} · ${escapeHTML(event.event_date)}</option>`).join('');
}

function renderEventDetail() {
  const detail = state.eventDetail;
  if (!detail) return;
  const { event, kit, scans, repairs } = detail;
  const scannedCount = kit.filter((item) => state.phase === 'pre' ? item.pre_scan_id : item.post_scan_id).length;
  const issueCount = kit.filter((item) => (state.phase === 'pre' ? item.pre_issue : item.post_issue)).length;
  const missingCount = state.phase === 'post' ? kit.filter((item) => item.pre_scan_id && !item.post_scan_id).length : 0;
  const categories = [...new Set(state.equipment.map((item) => item.category))].sort();
  const categoryOptions = categories.map((category) => `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`).join('');
  const rows = kit.map((item) => {
    const scanId = state.phase === 'pre' ? item.pre_scan_id : item.post_scan_id;
    const scannedAt = state.phase === 'pre' ? item.pre_scanned_at : item.post_scanned_at;
    const hasIssue = Boolean(state.phase === 'pre' ? item.pre_issue : item.post_issue);
    const note = state.phase === 'pre' ? item.pre_note : item.post_note;
    const currentIssue = state.phase === 'pre' ? item.pre_issue : item.post_issue;
    const issueScanId = currentIssue ? scanId : item.pre_issue ? item.pre_scan_id : item.post_issue ? item.post_scan_id : null;
    const issueNote = currentIssue ? note : item.pre_issue ? item.pre_note : item.post_note;
    const missing = state.phase === 'post' && item.pre_scan_id && !item.post_scan_id;
    return `<article class="check-item ${hasIssue ? 'has-issue' : ''}">
      <div><span class="item-id">${escapeHTML(item.id)}</span><span class="item-name">${escapeHTML(item.name)}</span><span class="muted">${escapeHTML(item.category)}</span></div>
      <div class="scan-cell"><b>${scanId ? escapeHTML(prettyTime(scannedAt)) : (missing ? (state.phase === 'post' ? '<span class="status-chip good">In Use</span>' : '<span class="status-chip warn">Missing</span>') : 'Not scanned')}</b>${hasIssue ? `<span class="status-chip warn">Issue · ${escapeHTML(note || 'Flagged')}</span>` : state.phase === 'post' && item.post_condition ? `<span class="status-chip ${item.post_condition === 'Good' ? 'good' : 'warn'}">${escapeHTML(item.post_condition)}</span>` : ''}</div>
      <div class="scan-cell"><b>${state.phase === 'pre' ? (item.post_scanned_at ? 'Post returned' : 'Post pending') : (item.pre_scanned_at ? `Pre: ${escapeHTML(prettyTime(item.pre_scanned_at))}` : 'No pre scan')}</b>${item.post_condition && state.phase === 'pre' ? escapeHTML(item.post_condition) : ''}</div>
      <div class="check-actions">${issueScanId ? `<button class="button button-small" data-repair="${escapeHTML(item.id)}" data-scan-id="${issueScanId}" data-note="${escapeHTML(issueNote || '')}" type="button">＋ Repair</button>` : ''}</div>
    </article>`;
  }).join('');
  const repairRows = repairs.map((repair) => `<div class="repair-row">
    <div><span class="item-id">${escapeHTML(repair.equipment_id)}</span><strong>${escapeHTML(repair.equipment_name)}</strong></div>
    <div><strong>${escapeHTML(repair.repaired_by)} · ${escapeHTML(prettyTime(repair.repaired_at))}</strong><p>Issue: ${escapeHTML(repair.issue)}</p><p>Work: ${escapeHTML(repair.work_performed)}</p></div>
    <div><span class="status-chip ${repair.needs_attention ? 'warn' : 'good'}">${repair.needs_attention ? 'Needs attention' : 'Resolved'}</span></div>
  </div>`).join('');
  const lastScan = scans.find((scan) => scan.phase === state.phase);

  $('#eventsView').innerHTML = `
    <div class="page-head">
      <div><button class="button back-button" data-back-events data-history="${state.showHistory}" type="button">← All events</button><p class="eyebrow">${escapeHTML(prettyDate(event.event_date))} / Event kit</p><h1>${escapeHTML(event.name)}</h1><div class="event-meta"><span><b>On-call:</b> ${escapeHTML(event.on_call_names || '—')} (${Number(event.on_call_count || 0)})</span><span><b>Package:</b> ${escapeHTML(event.client_package || '—')}</span><span><b>Room:</b> ${escapeHTML(event.function_room || '—')}</span></div></div>
      <div class="event-toolbar">${state.showHistory ? `<button class="button button-dark" data-print-event type="button">Print Event</button>` : `<button class="button" data-edit-event type="button">Edit event</button><a class="button" href="/api/events/${encodeURIComponent(event.id)}/export.csv">↓ Event CSV</a><button class="button button-danger" data-delete-event type="button">Delete event</button>`}</div>
    </div>
    <div class="event-summary"><div class="summary-item"><strong>${kit.filter((item) => item.pre_scan_id).length}/${kit.length}</strong><span>Pre complete</span></div><div class="summary-item"><strong>${kit.filter((item) => item.post_scan_id).length}/${kit.length}</strong><span>Post complete</span></div><div class="summary-item"><strong>${repairs.length}</strong><span>Repairs logged</span></div></div>
    <div class="checklist-toolbar"><div class="phase-switch" role="group" aria-label="Checklist phase"><button class="phase-button ${state.phase === 'pre' ? 'active' : ''}" data-phase="pre" type="button">PRE / Load in</button><button class="phase-button ${state.phase === 'post' ? 'active' : ''}" data-phase="post" type="button">POST / Load out</button></div><span class="phase-count">${scannedCount} scanned · ${issueCount} flagged${missingCount ? ` · ${missingCount} missing` : ''}</span><button class="button button-small" data-undo-scan type="button" ${lastScan ? '' : 'disabled'}>↶ Undo last scan</button></div>
    ${state.showHistory ? '' : `    <form id="scanForm" class="scan-panel">
      <div class="field"><label for="scanId">Scan QR / enter equipment ID</label><div class="scan-id"><input id="scanId" name="equipmentId" autocomplete="off" autocapitalize="characters" placeholder="AUD-001" required><button class="button button-primary" type="submit">Scan</button></div></div>
      <button id="cameraButton" class="button button-dark" type="button">▣ Camera</button>
      <div class="scan-options">
        <label class="toggle-label"><input id="scanIssue" type="checkbox"> Flag issue</label>
        <div class="field scan-note" id="scanNoteWrap" hidden><label for="scanNote">Issue note</label><textarea id="scanNote" placeholder="What should the next person know?"></textarea></div>
        ${state.phase === 'post' ? `<div class="field condition-select"><label for="scanCondition">Return condition</label><select id="scanCondition"><option>Good</option><option>Needs repair</option><option>Faulty</option></select></div>` : ''}
      </div>
      <p class="mobile-scan-help">USB/Bluetooth scanners work here like a keyboard. Press Enter to record each scan.</p>
    </form>
`}
    <div class="checklist">${rows}</div>
    <section class="repair-list"><div class="page-head"><div><p class="eyebrow">Event record</p><h2>Repair log</h2></div></div>${repairRows || '<p class="muted">No repairs recorded for this event.</p>'}</section>`;
}

function renderEquipment(filter = '') {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const direction = state.equipmentSortDirection === 'asc' ? 1 : -1;
  const visible = state.equipment
    .filter((item) => `${item.id} ${item.name} ${item.category} ${item.serial_number} ${item.asset_tag} ${item.brand_model} ${item.company} ${item.assigned_to} ${item.status}`.toLowerCase().includes(filter.toLowerCase()))
    .sort((left, right) => {
      const leftValue = state.equipmentSort === 'last_used' ? left.last_event_name || '' : left[state.equipmentSort] || '';
      const rightValue = state.equipmentSort === 'last_used' ? right.last_event_name || '' : right[state.equipmentSort] || '';
      return direction * collator.compare(String(leftValue), String(rightValue)) || collator.compare(left.id, right.id);
    });
  $('#equipmentView').innerHTML = `
    <div class="page-head"><div><p class="eyebrow">Asset register / 02</p><h1>Equipment</h1></div><div class="event-toolbar"><button class="button" data-add-category type="button">＋ Category</button><button class="button button-dark" data-print-labels type="button">▦ Print QR labels</button><button class="button" data-import-excel type="button">Import Excel</button><input id="equipmentImportFile" type="file" accept=".xlsx,.xls" hidden></div></div>
    <div class="inventory-layout">
      <form id="equipmentForm" class="register-form" enctype="multipart/form-data">
        <h2>Add equipment</h2>
        <div class="field"><label for="equipmentName">Name</label><input id="equipmentName" name="name" maxlength="120" placeholder="Wireless microphone" required></div>
        <div class="field"><label for="equipmentCategory">Category</label><select id="equipmentCategory" name="category" required><option value="">Choose category</option>${state.categories.map((value) => `<option value="${escapeHTML(value)}">${escapeHTML(value)}</option>`).join('')}</select></div>
        <div class="field"><label for="equipmentSerial">Serial number</label><input id="equipmentSerial" name="serialNumber" maxlength="120" placeholder="Optional"></div>
        <div class="field"><label for="equipmentAssetTag">Asset tag</label><input id="equipmentAssetTag" name="assetTag" maxlength="120" placeholder="Optional"></div>
        <div class="field"><label for="equipmentQuantity">Quantity</label><input id="equipmentQuantity" name="quantity" type="number" min="1" max="500" value="1" required></div>
        <div class="field"><label for="equipmentImage">Equipment image</label><div class="file-upload"><label class="file-upload-button" for="equipmentImage">Choose image</label><span id="equipmentImageFileName" class="file-upload-name" aria-live="polite">No image selected</span><input id="equipmentImage" class="file-upload-input" name="image" type="file" accept="image/png,image/jpeg,image/webp"></div><span class="muted">PNG, JPEG or WebP · max 5 MB</span></div>
        <button class="button button-primary" type="submit">＋ Add to register</button>
      </form>
      <div><div class="register-tools"><input id="equipmentSearch" type="search" value="${escapeHTML(filter)}" placeholder="Search name, category, serial, tag, or ID" aria-label="Search equipment"><label class="sort-control">Sort<select id="equipmentSort"><option value="name" ${state.equipmentSort === 'name' ? 'selected' : ''}>Name</option><option value="category" ${state.equipmentSort === 'category' ? 'selected' : ''}>Category</option><option value="id" ${state.equipmentSort === 'id' ? 'selected' : ''}>ID</option><option value="serial_number" ${state.equipmentSort === 'serial_number' ? 'selected' : ''}>Serial</option><option value="asset_tag" ${state.equipmentSort === 'asset_tag' ? 'selected' : ''}>Asset tag</option><option value="last_used" ${state.equipmentSort === 'last_used' ? 'selected' : ''}>Last used</option></select></label><button id="equipmentSortDirection" class="icon-button sort-direction" type="button" aria-label="Sort ${state.equipmentSortDirection === 'asc' ? 'descending' : 'ascending'}">${state.equipmentSortDirection === 'asc' ? '↑' : '↓'}</button><span class="status-chip">${state.equipmentTotal} assets</span></div><div class="equipment-list">${visible.map((item) => {
        const facts = [item.brand_model, item.serial_number && `S/N ${item.serial_number}`, item.asset_tag && `Tag ${item.asset_tag}`]
          .filter(Boolean).map(escapeHTML).join(' · ');
        const condition = item.inventory_condition?.split(':')[0];
        const needsAttention = item.status && !['In Use', 'Available'].includes(item.status);
        return `<article class="equipment-row"><div class="equipment-image">${item.image_filename ? `<img src="/media/${escapeHTML(item.image_filename)}" alt="${escapeHTML(item.name)}" loading="lazy">` : '<span>AV</span>'}</div><span class="item-id">${escapeHTML(item.id)}<small class="asset-tag-label">${escapeHTML(item.asset_tag || '')}</small></span><div class="equipment-description"><strong>${escapeHTML(item.name)}</strong><span>${facts}</span></div><span class="category">${escapeHTML(item.category)}</span><div class="last-used"><span>Last used: ${escapeHTML(item.last_event_name || 'Never')}</span>${item.status ? `<span class="status-chip ${needsAttention ? 'warn' : 'good'}">${escapeHTML(item.status)}</span>` : ''}${condition ? `<span class="inventory-condition" title="${escapeHTML(item.inventory_condition)}">${escapeHTML(condition)}</span>` : ''}</div><div class="row-actions"><button class="button button-small" data-history="${escapeHTML(item.id)}" type="button">History</button><button class="button button-small" data-edit-equipment="${escapeHTML(item.id)}" type="button">Edit</button><button class="button button-small button-danger" data-delete-equipment="${escapeHTML(item.id)}" type="button">Delete</button></div></article>`;
      }).join('') || '<div class="empty-state">No matching equipment.</div>'}</div></div>
    </div>
    </div>`

}

function renderReports() {
  $('#reportsView').innerHTML = `
    <div class="page-head"><div><p class="eyebrow">Downloads / 03</p><h1>Exports</h1></div></div>
    <div class="reports-grid">
      <article class="report-item"><p class="eyebrow">Inventory</p><h2>Full register</h2><p>Equipment IDs, categories, and archive status.</p><a class="button button-dark" href="/api/equipment/export.csv">↓ Download CSV</a></article>
      <article class="report-item"><p class="eyebrow">Follow-up</p><h2>Needs attention</h2><p>Flagged issues, return conditions, and unresolved repairs.</p><a class="button button-dark" href="/api/reports/attention.csv">↓ Download CSV</a></article>
    </div>
    <section class="repair-list"><p class="eyebrow">Event records</p><h2>Event exports</h2><div class="equipment-list">${state.events.map((event) => `<article class="event-export-row"><div class="event-export-info"><strong>${escapeHTML(event.name)}</strong><span>${escapeHTML(event.event_date)} · ${event.kit_count} items</span></div><a class="button button-small" href="/api/events/${encodeURIComponent(event.id)}/export.csv">↓ CSV</a></article>`).join('') || '<div class="empty-state">Create an event to enable event exports.</div>'}</div></section>`;
}

function openDialog(content) {
  const dialog = $('#modalDialog');
  dialog.innerHTML = content;
  dialog.showModal();
}

function openCategoryDialog() {
  openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Equipment register</p><h2>Add category</h2></div><button class="icon-button" data-close-modal aria-label="Close">×</button></div><form id="categoryForm" class="modal-form"><div class="field"><label for="newCategoryName">Category name</label><input id="newCategoryName" name="name" maxlength="80" placeholder="Audio" required></div><div class="modal-actions"><button class="button" data-close-modal type="button">Cancel</button><button class="button button-primary" type="submit">Save category</button></div></form></div>`);
  $('#newCategoryName').focus();
}

async function openEquipmentHistory(id) {
  try {
    const data = await api(`/api/equipment/${encodeURIComponent(id)}/history`);
    const history = data.history || [
      ...(data.scans || []).map((scan) => ({ date: scan.scanned_at, title: `${scan.phase.toUpperCase()} scan · ${scan.event_name}`, details: `${scan.issue ? `Issue: ${scan.note || 'Flagged'}` : 'No issue flagged'}${scan.condition ? ` · ${scan.condition}` : ''}` })),
      ...(data.repairs || []).map((repair) => ({ date: repair.repaired_at, title: `Repair · ${repair.event_name} · ${repair.repaired_by}`, details: `${repair.work_performed}${repair.needs_attention ? ' · Still needs attention' : ''}` }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));
    openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Equipment history</p><h2>${escapeHTML(data.equipment.name)}</h2><span class="item-id">${escapeHTML(data.equipment.id)} · ${escapeHTML(data.equipment.category)}</span></div><button class="icon-button" data-close-modal aria-label="Close">×</button></div><div class="history-list">${history.map((entry) => `<div class="history-entry"><strong>${escapeHTML(entry.title)}</strong><span>${escapeHTML(prettyTime(entry.date))} · ${escapeHTML(entry.details)}</span></div>`).join('') || '<p class="muted">No event history yet.</p>'}</div></div>`);
  } catch (error) { notify(error.message); }
}

function openRepairForm(itemId, sourceScanId, note) {
  const item = state.eventDetail.kit.find((entry) => entry.id === itemId);
  state.repairSource = { itemId, sourceScanId: sourceScanId ? Number(sourceScanId) : null };
  openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Event repair / ${escapeHTML(state.eventDetail.event.name)}</p><h2>Log repair</h2><span class="item-id">${escapeHTML(item.id)} · ${escapeHTML(item.name)}</span></div><button class="icon-button" data-close-modal aria-label="Close">×</button></div><form id="repairForm" class="modal-form"><div class="field"><label for="repairBy">Repaired by</label><input id="repairBy" name="repairedBy" maxlength="120" autocomplete="name" required></div><div class="field"><label for="repairIssue">Issue</label><textarea id="repairIssue" name="issue" maxlength="500" required>${escapeHTML(note)}</textarea></div><div class="field"><label for="repairWork">Work performed</label><textarea id="repairWork" name="workPerformed" maxlength="1000" required></textarea></div><label class="toggle-label"><input id="needsAttention" name="needsAttention" type="checkbox"> Still needs attention</label><div class="modal-actions"><button class="button" data-close-modal type="button">Cancel</button><button class="button button-primary" type="submit">Save repair</button></div></form></div>`);
  $('#repairBy').focus();
}

async function submitScan(id) {
  const equipmentId = id.trim().toUpperCase();
  if (!equipmentId || !state.currentEventId) return;
  try {
    const idempotencyKey = `${state.currentEventId}:${equipmentId}:${state.phase}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    const scan = await api(`/api/events/${encodeURIComponent(state.currentEventId)}/scans`, {
      method: 'POST', body: {
        equipmentId,
        phase: state.phase,
        issue: $('#scanIssue')?.checked || false,
        note: $('#scanNote')?.value || '',
        condition: state.phase === 'post' ? $('#scanCondition')?.value : undefined,
        idempotencyKey
      }
    });
    $('#scanId').value = '';
    if ($('#scanIssue')) $('#scanIssue').checked = false;
    if ($('#scanNote')) $('#scanNote').value = '';
    if ($('#scanNoteWrap')) $('#scanNoteWrap').hidden = true;
    notify(`${scan.equipment_id} recorded at ${prettyTime(scan.scanned_at)}`);
    await loadEventDetail(state.currentEventId);
    if (state.eventDetail?.event?.completed) { state.showHistory = true; await loadEvents(true); }
    $('#scanId')?.focus();
  } catch (error) { notify(error.message); }
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) return notify('Camera scanning requires HTTPS on the server or localhost.');
  const dialog = $('#cameraDialog');
  try {
    state.cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    $('#cameraVideo').srcObject = state.cameraStream;
    await $('#cameraVideo').play();
    dialog.showModal();
    scanCameraFrame();
  } catch (error) { notify(`Camera unavailable: ${error.message}`); }
}

async function scanCameraFrame() {
  const video = $('#cameraVideo');
  if (!state.cameraStream || video.readyState < 2) {
    state.cameraFrame = requestAnimationFrame(scanCameraFrame);
    return;
  }
  let code = null;
  try {
    if ('BarcodeDetector' in window) {
      state.cameraDetector ||= new BarcodeDetector({ formats: ['qr_code'] });
      const results = await state.cameraDetector.detect(video);
      code = results[0]?.rawValue || null;
    } else if (window.jsQR) {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      code = window.jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data || null;
    }
  } catch { /* Continue looking for the next frame. */ }
  if (code) {
    stopCamera();
    await submitScan(code);
    return;
  }
  state.cameraFrame = requestAnimationFrame(scanCameraFrame);
}

function stopCamera() {
  cancelAnimationFrame(state.cameraFrame);
  state.cameraStream?.getTracks().forEach((track) => track.stop());
  state.cameraStream = null;
  state.cameraDetector = null;
  if ($('#cameraDialog').open) $('#cameraDialog').close();
}

function printLabels() {
  if (!window.qrcode) return notify('QR label library did not load. Check the server has internet access.');
  const items = state.equipment.filter((item) => !item.archived);
  const labels = items.map((item) => {
    const qr = window.qrcode(0, 'M');
    qr.addData(item.id);
    qr.make();
    return `<div class="print-label">${qr.createSvgTag(4, 0)}<div><strong>${escapeHTML(item.name)}</strong><span>${escapeHTML(item.id)}<br>${escapeHTML(item.category)}</span></div></div>`;
  }).join('');
  $('#printArea').innerHTML = `<div class="print-sheet">${labels}</div>`;
  window.print();
}

function printEvent() {
  const detail = state.eventDetail;
  if (!detail) return;
  const { event, kit, repairs } = detail;
  const preCount = kit.filter((item) => item.pre_scan_id).length;
  const postCount = kit.filter((item) => item.post_scan_id).length;
  const rows = kit.map((item) => `<tr><td>${escapeHTML(item.id)}</td><td>${escapeHTML(item.name)}</td><td>${escapeHTML(item.category)}</td><td>${item.pre_scan_id ? escapeHTML(prettyTime(item.pre_scanned_at)) : 'Not scanned'}</td><td>${item.post_scan_id ? escapeHTML(prettyTime(item.post_scanned_at)) : 'Not scanned'}</td><td>${escapeHTML(item.post_condition || '')}</td></tr>`).join('');
  const repairRows = (repairs || []).map((repair) => `<tr><td>${escapeHTML(repair.equipment_id)}</td><td>${escapeHTML(repair.equipment_name)}</td><td>${escapeHTML(repair.repaired_by)}</td><td>${escapeHTML(prettyTime(repair.repaired_at))}</td><td>${escapeHTML(repair.issue)}</td><td>${repair.needs_attention ? 'Needs attention' : 'Resolved'}</td></tr>`).join('');
  $('#printArea').innerHTML = `
    <div class="print-sheet print-event">
      <header class="print-header">
        <div class="print-brand">AV Event Inventory</div>
        <h1>${escapeHTML(event.name)}</h1>
        <p class="print-meta">${escapeHTML(prettyDate(event.event_date))} · On-call: ${escapeHTML(event.on_call_names || '—')} (${Number(event.on_call_count || 0)}) · Package: ${escapeHTML(event.client_package || '—')} · Room: ${escapeHTML(event.function_room || '—')}</p>
      </header>
      <section class="print-summary">
        <div><strong>${preCount}/${kit.length}</strong><span>Pre scanned</span></div>
        <div><strong>${postCount}/${kit.length}</strong><span>Post scanned</span></div>
        <div><strong>${(repairs || []).length}</strong><span>Repairs</span></div>
      </section>
      <h2>Equipment checklist</h2>
      <table class="print-table">
        <thead><tr><th>ID</th><th>Name</th><th>Category</th><th>Pre</th><th>Post</th><th>Condition</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <h2>Repairs</h2>
      ${repairRows ? `<table class="print-table"><thead><tr><th>ID</th><th>Equipment</th><th>Technician</th><th>When</th><th>Issue</th><th>Status</th></tr></thead><tbody>${repairRows}</tbody></table>` : '<p class="print-muted">No repairs recorded.</p>'}
    </div>`;
  window.print();
}

document.addEventListener('click', async (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.view) {
    const isHistoryBtn = target.hasAttribute('data-history');
    state.showHistory = isHistoryBtn;
    return showView(target.dataset.view);
  }
  if (target.hasAttribute('data-theme-toggle')) {
    const theme = state.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('marquis-theme', theme); } catch { /* Continue without persisted preference. */ }
    return applyTheme(theme);
  }
  if (target.hasAttribute('data-add-category')) return openCategoryDialog();
  if (target.id === 'equipmentSortDirection') {
    state.equipmentSortDirection = state.equipmentSortDirection === 'asc' ? 'desc' : 'asc';
    return renderEquipment($('#equipmentSearch')?.value || '');
  }
  if (target.hasAttribute('data-open-event')) return loadEventDetail(target.dataset.openEvent);
  if (target.hasAttribute('data-back-events')) { state.currentEventId = null; state.eventDetail = null; state.showHistory = target.dataset.history === 'true'; return renderEvents(); }
  if (target.dataset.phase) { state.phase = target.dataset.phase; return renderEventDetail(); }
  if (target.hasAttribute('data-repair')) return openRepairForm(target.dataset.repair, target.dataset.scanId, target.dataset.note);
  if (target.hasAttribute('data-history')) return openEquipmentHistory(target.dataset.history);
  if (target.hasAttribute('data-edit-equipment')) {
    const item = state.equipment.find((entry) => entry.id === target.dataset.editEquipment);
    return openDialog(`
      <div class="modal-content">
        <div class="modal-head"><div><p class="eyebrow">Asset register</p><h2>Edit equipment</h2><span class="item-id">${escapeHTML(item.id)}</span></div><button class="icon-button" data-close-modal aria-label="Close">×</button></div>
        <form id="editEquipmentForm" class="modal-form" enctype="multipart/form-data">
          <input type="hidden" name="id" value="${escapeHTML(item.id)}">
          <div class="field"><label for="editName">Name</label><input id="editName" name="name" value="${escapeHTML(item.name)}" required></div>
          <div class="field"><label for="editCategory">Category</label><input id="editCategory" name="category" value="${escapeHTML(item.category)}" required></div>
          <div class="field"><label for="editSerial">Serial number</label><input id="editSerial" name="serialNumber" maxlength="120" value="${escapeHTML(item.serial_number || '')}"></div>
          <div class="field"><label for="editAssetTag">Asset tag</label><input id="editAssetTag" name="assetTag" maxlength="120" value="${escapeHTML(item.asset_tag || '')}"></div>
          ${item.image_filename ? `<img class="edit-equipment-image" src="/media/${escapeHTML(item.image_filename)}" alt="Current ${escapeHTML(item.name)} image">` : ''}
          <div class="field"><label for="editImage">${item.image_filename ? 'Replace image' : 'Equipment image'}</label><div class="file-upload"><label class="file-upload-button" for="editImage">${item.image_filename ? 'Replace image' : 'Choose image'}</label><span id="editImageFileName" class="file-upload-name" aria-live="polite">No new image selected</span><input id="editImage" class="file-upload-input" name="image" type="file" accept="image/png,image/jpeg,image/webp"></div><span class="muted">PNG, JPEG or WebP · max 5 MB</span></div>
          ${item.image_filename ? '<label class="toggle-label"><input name="removeImage" type="checkbox" value="true"> Remove current image</label>' : ''}
          <div class="modal-actions"><button class="button" data-close-modal type="button">Cancel</button><button class="button button-primary" type="submit">Save changes</button></div>
        </form>
      </div>`);
  }
  if (target.hasAttribute('data-delete-equipment')) {
    const id = target.dataset.deleteEquipment;
    if (!confirm(`Delete ${id} from active equipment? Existing event history will be retained.`)) return;
    try { await api(`/api/equipment/${encodeURIComponent(id)}`, { method: 'DELETE' }); await Promise.all([loadEquipment(), loadQRGallery()]); notify('Equipment removed from active register.'); } catch (error) { notify(error.message); }
  }
  if (target.hasAttribute('data-edit-event')) {
    const event = state.eventDetail.event;
    openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Edit event</p><h2>${escapeHTML(event.name)}</h2></div><button class="icon-button" data-close-modal aria-label="Close">×</button></div><form id="eventEditForm" class="modal-form"><div class="field"><label for="editEventName">Event name</label><input id="editEventName" name="name" value="${escapeHTML(event.name)}" required></div><div class="field"><label for="editEventDate">Event date</label><input id="editEventDate" name="date" type="date" value="${escapeHTML(event.event_date)}" required></div><div class="field"><label for="editOnCallNames">On-call person names</label><input id="editOnCallNames" name="onCallNames" value="${escapeHTML(event.on_call_names || '')}"></div><div class="field"><label for="editOnCallCount">On-call persons (count)</label><input id="editOnCallCount" name="onCallCount" type="number" min="0" value="${Number(event.on_call_count || 0)}"></div><div class="field"><label for="editClientPackage">Client package</label><input id="editClientPackage" name="clientPackage" value="${escapeHTML(event.client_package || '')}"></div><div class="field"><label for="editFunctionRoom">Function room used</label><input id="editFunctionRoom" name="functionRoom" value="${escapeHTML(event.function_room || '')}"></div><div class="modal-actions"><button class="button" data-close-modal type="button">Cancel</button><button class="button button-primary" type="submit">Save</button></div></form></div>`);
    return;
  }
  if (target.hasAttribute('data-toggle-history')) { state.showHistory = !state.showHistory; return loadEvents(state.showHistory); }
  if (target.hasAttribute('data-complete-event')) {
    const id = target.dataset.completeEvent;
    await api(`/api/events/${encodeURIComponent(id)}/complete`, { method: 'POST' });
    await loadEvents();
    notify('Event marked complete.');
    return;
  }
  if (target.hasAttribute('data-delete-event')) {
    if (!confirm('Delete this event and its scans, kit, and repair log? This cannot be undone.')) return;
    try { await api(`/api/events/${encodeURIComponent(state.currentEventId)}`, { method: 'DELETE' }); state.currentEventId = null; await loadEvents(); } catch (error) { notify(error.message); }
  }
  if (target.hasAttribute('data-undo-scan')) {
    try { await api(`/api/events/${encodeURIComponent(state.currentEventId)}/scans/latest?phase=${state.phase}`, { method: 'DELETE' }); await loadEventDetail(state.currentEventId); notify('Latest scan undone.'); } catch (error) { notify(error.message); }
  }
  if (target.hasAttribute('data-print-labels')) return printLabels();
  if (target.hasAttribute('data-import-excel')) {
    const input = $('#equipmentImportFile');
    if (!input) return;
    input.onchange = async () => {
      if (!input.files?.length) return;
      const formData = new FormData();
      formData.append('file', input.files[0]);
      try {
        const result = await api('/api/equipment/import', { method: 'POST', body: formData });
        await loadEquipment();
        await loadQRGallery();
        notify(`Imported ${result.imported} items. Skipped ${result.skipped}.`);
      } catch (error) { notify(error.message); }
      input.value = '';
    };
    input.click();
    return;
  }
  if (target.hasAttribute('data-print-event')) return printEvent();
  if (target.hasAttribute('data-print-qr')) return printLabels();
  if (target.hasAttribute('data-download-qr')) {
    const itemId = target.dataset.downloadQr;
    const svg = qrSvg(itemId);
    if (!svg) return notify('QR label library did not load.');
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${itemId}.svg`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    notify(`Downloaded ${itemId}.svg`);
    return;
  }
  if (target.id === 'cameraButton') return startCamera();
  if (target.hasAttribute('data-close-modal')) return $('#modalDialog').close();
  if (target.hasAttribute('data-close-camera')) return stopCamera();
  if (target.id === 'logoutButton') {
    await api('/api/logout', { method: 'POST' });
    $('#appShell').hidden = true;
    $('#loginView').hidden = false;
  }
});

document.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const formId = form.getAttribute('id');
  const data = Object.fromEntries(new FormData(form));
  try {
    if (formId === 'loginForm') {
      await api('/api/login', { method: 'POST', body: { password: data.password } });
      $('#loginError').textContent = '';
      $('#loginView').hidden = true;
      $('#appShell').hidden = false;
      await Promise.all([loadEvents(), loadEquipment()]);
    } else if (formId === 'categoryForm') {
      const created = await api('/api/categories', { method: 'POST', body: data });
      state.categories = [...state.categories, created.name].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
      const categorySelect = $('#equipmentCategory');
      categorySelect.add(new Option(created.name, created.name));
      categorySelect.value = created.name;
      $('#modalDialog').close();
      notify('Category added.');
    } else if (formId === 'eventCreateForm') {
      const created = await api('/api/events', { method: 'POST', body: data });
      form.reset();
      await loadEvents();
      await loadEventDetail(created.id);
    } else if (formId === 'eventEditForm') {
      await api(`/api/events/${encodeURIComponent(state.currentEventId)}`, { method: 'PUT', body: data });
      $('#modalDialog').close();
      await loadEventDetail(state.currentEventId);
      await loadEvents();
      notify('Event updated.');
    } else if (formId === 'equipmentImportForm') {
      const equipmentData = new FormData(form);
      const result = await api('/api/equipment/import', { method: 'POST', body: equipmentData });
      form.reset();
      await loadEquipment();
      await loadQRGallery();
      notify(`Imported ${result.imported} items. Skipped ${result.skipped}.`);
    } else if (formId === 'equipmentForm') {
      const equipmentData = new FormData(form);
      equipmentData.set('quantity', String(Number(data.quantity)));
      const created = await api('/api/equipment', { method: 'POST', body: equipmentData });
      form.reset();
      $('#equipmentQuantity').value = '1';
      $('#equipmentImageFileName').textContent = 'No image selected';
      await Promise.all([loadEquipment(), loadQRGallery()]);
      notify(`${created.length} item${created.length === 1 ? '' : 's'} added. First ID: ${created[0].id}`);
    } else if (formId === 'editEquipmentForm') {
      await api(`/api/equipment/${encodeURIComponent(data.id)}`, { method: 'PUT', body: new FormData(form) });
      $('#modalDialog').close();
      await Promise.all([loadEquipment(), loadQRGallery()]);
      notify('Equipment updated.');
    } else if (formId === 'kitForm') {
      const mode = data.mode;
      const body = mode === 'categories' ? { mode, categories: [data.category] }
        : mode === 'ids' ? { mode, ids: data.ids.split(/[\s,;]+/).filter(Boolean) }
          : mode === 'copy' ? { mode, sourceEventId: data.sourceEventId } : { mode };
      const result = await api(`/api/events/${encodeURIComponent(state.currentEventId)}/kit`, { method: 'POST', body });
      await loadEventDetail(state.currentEventId);
      notify(`${result.added} item${result.added === 1 ? '' : 's'} added to kit.`);
    } else if (formId === 'scanForm') {
      await submitScan(data.equipmentId);
    } else if (formId === 'repairForm') {
      await api(`/api/events/${encodeURIComponent(state.currentEventId)}/repairs`, { method: 'POST', body: {
        equipmentId: state.repairSource.itemId,
        sourceScanId: state.repairSource.sourceScanId,
        repairedBy: data.repairedBy,
        issue: data.issue,
        workPerformed: data.workPerformed,
        needsAttention: $('#needsAttention').checked
      } });
      $('#modalDialog').close();
      await loadEventDetail(state.currentEventId);
      notify('Repair record saved.');
    }
  } catch (error) {
    if (formId === 'loginForm') $('#loginError').textContent = error.message;
    else notify(error.message);
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'equipmentSearch') {
    const value = event.target.value;
    const cursor = event.target.selectionStart ?? value.length;
    renderEquipment(value);
    const search = $('#equipmentSearch');
    search.focus();
    search.setSelectionRange(cursor, cursor);
  }
  if (event.target.id === 'qrGallerySearch') {
    return renderQRGallery(event.target.value);
  }
  if (event.target.id === 'scanIssue') $('#scanNoteWrap').hidden = !event.target.checked;
});

document.addEventListener('change', (event) => {
  if (event.target.matches('input[type="file"][name="image"]')) {
    const fileNameId = event.target.id === 'equipmentImage' ? 'equipmentImageFileName' : 'editImageFileName';
    const fileName = event.target.files?.[0]?.name || (event.target.id === 'equipmentImage' ? 'No image selected' : 'No new image selected');
    $(`#${fileNameId}`).textContent = fileName;
  }
  if (event.target.id === 'equipmentSort') {
    state.equipmentSort = event.target.value;
    return renderEquipment($('#equipmentSearch')?.value || '');
  }
  if (event.target.id === 'kitMode') {
    $$('[data-mode-field]').forEach((field) => { field.hidden = field.dataset.modeField !== event.target.value; });
  }
});

window.addEventListener('beforeprint', () => { $('#appShell').hidden = true; });
window.addEventListener('afterprint', () => { $('#appShell').hidden = false; });

async function boot() {
  applyTheme(state.theme);
  try {
    const session = await api('/api/session');
    $('#loginView').hidden = session.authenticated;
    $('#appShell').hidden = !session.authenticated;
    if (session.authenticated) await Promise.all([loadEvents(), loadEquipment()]);
  } catch (error) {
    $('#loginView').hidden = false;
    $('#loginError').textContent = error.message;
  }
}

boot();