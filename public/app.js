const state = {
  user: null,
  users: [],
  crew: [],
  view: 'events',
  showCompletedOnly: false,
  showHistory: false,
  events: [],
  eventsTotal: 0,
  eventsHasMore: false,
  loadingEvents: false,
  reportEvents: [],
  discrepancies: [],
  availability: null,
  availabilityEvents: [],
  availabilityCandidates: null,
  availabilitySelectedEventId: '',
  availabilityCandidatesLoading: false,
  availabilityCrewSearch: '',
  availabilityCrewFilter: 'ALL',
  dashboard: null,
  eventFilters: {},
  notifications: [],
  unreadNotifications: 0,
  equipment: [],
  equipmentTotal: 0,
<<<<<<< HEAD
=======
  equipmentHasMore: false,
  equipmentSearch: '',
  equipmentSearchTimer: null,
>>>>>>> testing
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
<<<<<<< HEAD
  repairSource: null,
  qrGallery: [],
  qrGalleryTotal: 0,
  qrGalleryFilter: ''
=======
  cameraSubmitting: false,
  cameraBlockedCode: null,
  cameraClearFrames: 0,
  repairSource: null
>>>>>>> testing
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const actionIconPaths = {
  add: '<path d="M12 5v14m-7-7h14"/>', save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  edit: '<path d="m15 5 4 4M4 20l4-.8L19.5 7.7a2.1 2.1 0 0 0-3-3L5 16.2 4 20Z"/>',
  trash: '<path d="M3 6h18m-2 0-1 14H6L5 6m3 0V4h8v2m-6 4v6m4-6v6"/>',
  scan: '<path d="M4 7V4h3m10 0h3v3M4 17v3h3m10 0h3v-3M7 12h10"/>',
  print: '<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m4-5 5 5 5-5m-5 5V3"/>',
  check: '<path d="m5 12 4 4L19 6"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  open: '<path d="M14 3h7v7m-1-6-9 9"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>', retry: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.5-3"/>',
  login: '<path d="M10 17l5-5-5-5m5 5H3m9-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>'
};
function buttonIcon(button) {
  if (button.classList.contains('nav-button') || button.classList.contains('event-card') || button.querySelector('svg')) return '';
  if (button.classList.contains('icon-button')) return /close|dismiss|cancel/i.test(button.getAttribute('aria-label') || '') ? 'close' : '';
  if (button.dataset.openEvent && !button.classList.contains('event-card')) return 'open';
  const text = `${button.getAttribute('aria-label') || ''} ${button.dataset.action || ''} ${button.textContent || ''}`.trim().toLowerCase();
  if (/sign out|log ?out|sign in|log ?in/.test(text)) return 'login';
  if (/mark read|resolve|complete|return/.test(text)) return 'check';
  if (/save|update|submit/.test(text)) return 'save';
  if (/delete|remove|archive/.test(text)) return 'trash';
  if (/scan|camera/.test(text)) return 'scan';
  if (/print/.test(text)) return 'print';
  if (/export|download|csv/.test(text)) return 'download';
  if (/search|filter/.test(text)) return 'search';
  if (/add|create|new|weekly hours|exception/.test(text)) return 'add';
  if (/edit|change/.test(text)) return 'edit';
  if (/open|view|history|details/.test(text)) return 'open';
  if (/retry|try again/.test(text)) return 'retry';
  if (/close|cancel/.test(text)) return 'close';
  return '';
}
function enhanceButtonIcons(root = document) {
  const buttons = root instanceof Element && root.matches('button') ? [root] : $$('button', root);
  buttons.forEach(button => {
    const key = buttonIcon(button);
    if (key && !button.querySelector('.ui-icon')) {
      const icon = `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true">${actionIconPaths[key]}</svg>`;
      if (button.classList.contains('icon-button')) button.innerHTML = icon;
      else button.insertAdjacentHTML('afterbegin', icon);
    }
  });
}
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
    const nextTheme = isDark ? 'light' : 'dark';
    const label = `${isDark ? 'Dark' : 'Light'} theme active. Switch to ${nextTheme} theme`;
    button.innerHTML = isDark
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.3A8.7 8.7 0 0 1 8.7 3.8 8.8 8.8 0 1 0 20.2 15.3Z"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(isDark));
    button.title = label;
  });
  const themeColor = $('meta[name="theme-color"]');
  if (themeColor) themeColor.content = isDark ? '#101715' : '#182322';
}

function routeHash() {
  const params = new URLSearchParams();
  params.set('view', state.view);
  if (state.view === 'events' && state.showHistory) params.set('history', '1');
  if (state.currentEventId) params.set('event', state.currentEventId);
  return `#${params.toString()}`;
}

function writeRoute(replace = false) {
  const hash = routeHash();
  if (location.hash === hash) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', hash);
}

function syncNavigation() {
  const role = state.user?.role || 'USER';
  $$('.nav-button').forEach(button => {
    const visibleForRole = button.dataset.role.split(' ').includes(role);
    const isCurrent = visibleForRole && button.dataset.view === state.view;
    button.classList.toggle('active', isCurrent);
    if (isCurrent) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function focusCurrentHeading() {
  const heading = state.currentEventId ? $('#eventsView h1') : $(`#${state.view}View h1`);
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

function showView(view, { push = true, focus = true, keepHistory = false } = {}) {
  state.view = view;
  state.currentEventId = null;
  if (view !== 'events' || !keepHistory) state.showHistory = false;
  $$('.view').forEach(section => { section.hidden = section.id !== `${view}View`; });
  syncNavigation();
  if (push) writeRoute();

  let pending;
  if (view === 'events') pending = loadEvents(state.showHistory);
  else if (view === 'equipment') pending = loadEquipment();
  else if (view === 'reports') pending = loadAllReportEvents();
  else if (view === 'qrgallery') pending = loadQRGallery();
  else if (view === 'users') pending = loadUsers();
  else if (view === 'crew') pending = loadCrew();
  else if (view === 'review') pending = loadDiscrepancies();
  else if (view === 'availability') pending = loadAvailability();
  if (focus) Promise.resolve(pending).then(focusCurrentHeading);
  return pending;
}

let lastHandledRouteHash = null;
function restoreRouteFromLocation() {
  if (lastHandledRouteHash === location.hash) return;
  lastHandledRouteHash = location.hash;
  const params = new URLSearchParams(location.hash.slice(1));
  const legacyView = location.hash.slice(1);
  const requestedView = params.get('view') || (['events', 'equipment', 'qrgallery', 'reports', 'crew', 'users', 'review', 'availability'].includes(legacyView) ? legacyView : 'events');
  const role = state.user?.role || 'USER';
  const canOpen = $$('[data-role]').some(item => item.dataset.view === requestedView && item.dataset.role.split(' ').includes(role));
  const view = canOpen ? requestedView : 'events';
  state.showHistory = view === 'events' && params.get('history') === '1';
  const pendingView = showView(view, { push: false, focus: false, keepHistory: true });
  const eventId = view === 'events' ? params.get('event') : null;
  if (eventId) loadEventDetail(eventId, { push: false }).then(focusCurrentHeading);
  else { writeRoute(true); Promise.resolve(pendingView).then(focusCurrentHeading); }
}

function applyRoleNavigation() {
  const role = state.user?.role || 'USER';
  if (role === 'SUPER_ADMIN') state.eventFilters = {};
  $$('[data-role]').forEach((item) => { item.hidden = !item.dataset.role.split(' ').includes(role); });
  $('#appShell').dataset.role = role;
}

async function loadUsers() {
  try { state.users = await api('/api/admin/users'); renderUsers(); } catch (error) { notify(error.message); }
}
function renderUsers() {
  $('#usersView').innerHTML = `<div class="page-head"><div><p class="eyebrow">Administration</p><h1>User Access</h1></div></div>
    <form id="userCreateForm" class="event-create"><div class="field"><label>Username</label><input name="username" required minlength="3"></div><div class="field"><label>Display name</label><input name="displayName" required></div><div class="field"><label>Initial password</label><input name="password" type="password" minlength="12" required></div><div class="field"><label>Role</label><select name="role"><option value="USER">User</option><option value="ADMIN">Admin</option><option value="SUPER_ADMIN">Super Admin</option></select></div><button class="button button-primary">Create account</button></form>
    <div class="access-list">${state.users.map(user => `<article class="access-card"><div class="access-person"><strong>${escapeHTML(user.display_name)}</strong><span>@${escapeHTML(user.username)}</span></div><label class="access-field">Role<select data-user-role="${escapeHTML(user.id)}"><option value="USER" ${user.role==='USER'?'selected':''}>User</option><option value="ADMIN" ${user.role==='ADMIN'?'selected':''}>Admin</option><option value="SUPER_ADMIN" ${user.role==='SUPER_ADMIN'?'selected':''}>Super Admin</option></select></label><label class="toggle-label"><input type="checkbox" data-user-active="${escapeHTML(user.id)}" ${user.active?'checked':''}> Active</label><button class="button button-danger" data-delete-user="${escapeHTML(user.id)}" type="button" ${user.id===state.user?.id?'disabled title="You cannot delete your own account"':''}>Delete access</button></article>`).join('')}</div>`;
}
async function loadNotifications({ quiet = false } = {}) {
  if (!state.user) return;
  try {
    const result = await api('/api/notifications'); state.notifications = result.notifications || []; state.unreadNotifications = result.unreadCount || 0;
    const badge = $('#notificationBadge'); badge.textContent = String(state.unreadNotifications); badge.hidden = !state.unreadNotifications; $('#notificationsButton').setAttribute('aria-label', state.unreadNotifications ? `Notifications, ${state.unreadNotifications} unread` : 'Notifications');
  } catch (error) { if (!quiet) notify(error.message); }
}
function openNotifications() {
  openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Updates</p><h2>Notifications</h2><p class="muted">Unread updates assigned to your account.</p></div><button class="icon-button" data-close-modal aria-label="Close">&times;</button></div><div class="notification-list">${state.notifications.map(item => `<article class="notification-row unread"><div><strong>${escapeHTML(item.message)}</strong><time>${escapeHTML(prettyTime(item.created_at))}</time></div><div class="notification-actions">${item.event_id ? `<button class="button button-small" data-open-event="${escapeHTML(item.event_id)}" type="button">Open event</button>` : ''}<button class="button button-small button-primary" data-mark-notification="${escapeHTML(item.id)}" type="button">Mark read</button></div></article>`).join('') || '<div class="availability-empty"><strong>You’re all caught up</strong><span>New updates will appear here.</span></div>'}</div></div>`);
}
async function loadCrew() {
  try { state.crew = await api('/api/admin/crew'); renderCrew(); } catch (error) { notify(error.message); }
}
async function loadDiscrepancies() {
  try {
    const result = await api('/api/review/discrepancies');
    state.discrepancies = result.discrepancies || [];
    renderDiscrepancies();
  } catch (error) {
    notify(error.message);
    $('#reviewView').innerHTML = `<div class="empty-state"><strong>Review queue could not be loaded.</strong><p>${escapeHTML(error.message)}</p></div>`;
  }
}
function renderDiscrepancies() {
  const cards = state.discrepancies.map(item => `<article class="discrepancy-card">
    <div class="discrepancy-info"><p class="eyebrow">${escapeHTML(prettyDate(item.event_date))} / ${escapeHTML(item.function_room || 'Event')}</p><h2>${escapeHTML(item.event_name)}</h2><strong>${escapeHTML(item.equipment_id)} / ${escapeHTML(item.equipment_name)}</strong><span>${escapeHTML(item.category)} / Deployed ${escapeHTML(prettyTime(item.detected_at))}</span><button class="button" type="button" data-review-event="${escapeHTML(item.event_id)}">Open event</button></div>
    <form class="discrepancy-review-form" data-event-id="${escapeHTML(item.event_id)}" data-equipment-id="${escapeHTML(item.equipment_id)}"><label class="field"><span>Review outcome</span><select name="resolution" required><option value="CONFIRMED_LOST">Confirmed lost</option><option value="RETURNED_LATE">Returned late</option><option value="DATA_ENTRY_ERROR">Data entry error</option><option value="OTHER">Other</option></select></label><label class="field"><span>Manager note</span><textarea name="note" maxlength="1000" placeholder="Add context for the audit trail"></textarea></label><button class="button button-primary" type="submit">Resolve discrepancy</button></form>
  </article>`).join('');
  $('#reviewView').innerHTML = `<div class="page-head"><div><p class="eyebrow">Manager review</p><h1>Equipment discrepancies</h1><p class="muted">Unresolved returns from completed events. Late return scans remain here until reviewed.</p></div><span class="status-chip ${state.discrepancies.length ? 'warn' : 'good'}">${state.discrepancies.length} open</span></div>
    ${cards ? `<div class="discrepancy-list">${cards}</div>` : '<div class="empty-state"><strong>No open discrepancies.</strong><p>Items deployed to completed events without a return scan will appear here.</p></div>'}`;
}
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
async function loadAvailabilityCandidates(eventId) {
  if (!eventId) { state.availabilityCandidates = null; state.availabilityCandidatesLoading = false; renderSuperAvailability(); return; }
  state.availabilityCandidates = null;
  state.availabilityCandidatesLoading = true;
  renderSuperAvailability();
  try {
    state.availabilityCandidates = await api(`/api/admin/events/${encodeURIComponent(eventId)}/crew-candidates`);
  } catch (error) { notify(error.message); }
  finally { state.availabilityCandidatesLoading = false; renderSuperAvailability(); }
}
async function loadAvailability() {
  try {
    if (state.user?.role === 'ADMIN') {
      state.availability = await api('/api/availability/me');
      renderAdminAvailability();
      return;
    }
    const [availability, events] = await Promise.all([
      api('/api/admin/crew-availability'),
      api('/api/events?limit=200&offset=0')
    ]);
    state.availability = availability;
    state.availabilityEvents = (events.events || []).filter(event => !['COMPLETED', 'CANCELLED'].includes(event.status));
    if (!state.availabilityEvents.some(event => event.id === state.availabilitySelectedEventId)) state.availabilitySelectedEventId = state.availabilityEvents[0]?.id || '';
    await loadAvailabilityCandidates(state.availabilitySelectedEventId);
  } catch (error) {
    notify(error.message);
    $('#availabilityView').innerHTML = `<div class="empty-state"><strong>Availability could not be loaded.</strong><p>${escapeHTML(error.message)}</p></div>`;
  }
}
function renderAdminAvailability() {
  const data = state.availability;
  const rules = data.rules.map(rule => `<article class="availability-entry"><div class="availability-entry-main"><span class="availability-day">${weekdays[rule.weekday]}</span><strong>${escapeHTML(rule.start_time)} <span aria-hidden="true">&ndash;</span> ${escapeHTML(rule.end_time)}</strong><span>${rule.effective_from || rule.effective_until ? `Effective ${escapeHTML(rule.effective_from || 'any date')} to ${escapeHTML(rule.effective_until || 'any date')}` : 'Repeats every week'}</span></div><button class="button button-quiet button-danger" type="button" data-delete-availability-rule="${escapeHTML(rule.id)}" aria-label="Remove ${weekdays[rule.weekday]} availability">Remove</button></article>`).join('');
  const overrides = data.overrides.map(item => `<article class="availability-entry"><div class="availability-entry-main"><span class="availability-day">${escapeHTML(prettyDate(item.event_date))}</span><strong>${item.start_time ? `${escapeHTML(item.start_time)} <span aria-hidden="true">&ndash;</span> ${escapeHTML(item.end_time)}` : 'All day'} <span class="status-chip ${item.status === 'AVAILABLE' ? 'good' : 'warn'}">${item.status === 'AVAILABLE' ? 'Available' : 'Unavailable'}</span></strong>${item.note ? `<span>${escapeHTML(item.note)}</span>` : '<span>Date-specific schedule change</span>'}</div><button class="button button-quiet button-danger" type="button" data-delete-availability-override="${escapeHTML(item.id)}" aria-label="Remove exception for ${escapeHTML(item.event_date)}">Remove</button></article>`).join('');
  const assigned = data.events.map(event => `<article class="availability-entry"><div class="availability-entry-main"><span class="availability-day">${escapeHTML(prettyDate(event.event_date))}</span><strong>${escapeHTML(event.name)}</strong><span>${escapeHTML(event.setup_time || event.event_start_time || 'Time not set')} <span aria-hidden="true">&ndash;</span> ${escapeHTML(event.event_end_time || 'End not set')} · ${escapeHTML(event.function_room || 'Room not set')}</span></div><span class="status-chip">${escapeHTML(event.status.replaceAll('_', ' '))}</span></article>`).join('');
  $('#availabilityView').innerHTML = `<div class="page-head availability-head"><div><p class="eyebrow">Crew schedule <span class="eyebrow-separator">/</span> ${escapeHTML(data.timezone)}</p><h1>My availability</h1><p class="muted">Keep your regular hours current. Add an exception when a specific date is different.</p></div></div>
    <div class="availability-summary"><article><span>Weekly windows</span><strong>${data.rules.length}</strong><small>Repeating schedule entries</small></article><article><span>Date exceptions</span><strong>${data.overrides.length}</strong><small>Specific day changes</small></article><article><span>Upcoming assignments</span><strong>${data.events.length}</strong><small>Events you are assigned to</small></article></div>
    <section class="availability-layout"><article class="availability-panel"><div class="panel-heading"><div><p class="eyebrow">Regular schedule</p><h2>Weekly availability</h2><p class="muted">Add the time ranges when you can take an event assignment.</p></div></div><form id="availabilityRuleForm" class="availability-form"><label class="field"><span>Day of week</span><select name="weekday">${weekdays.map((day,index)=>`<option value="${index}">${day}</option>`).join('')}</select></label><label class="field"><span>Available from</span><input name="startTime" type="time" required></label><label class="field"><span>Available until</span><input name="endTime" type="time" required></label><label class="field"><span>Starts on <small>(optional)</small></span><input name="effectiveFrom" type="date"></label><label class="field"><span>Ends on <small>(optional)</small></span><input name="effectiveUntil" type="date"></label><div class="form-submit-row"><button class="button button-primary" type="submit">Add weekly hours</button></div></form><div class="availability-list">${rules || '<div class="availability-empty"><strong>No weekly hours yet</strong><span>Add a repeating schedule so managers can see when you are available.</span></div>'}</div></article>
    <article class="availability-panel"><div class="panel-heading"><div><p class="eyebrow">One-time change</p><h2>Date exception</h2><p class="muted">Block a date, or mark extra availability outside your normal hours.</p></div></div><form id="availabilityOverrideForm" class="availability-form"><label class="field"><span>Date</span><input name="eventDate" type="date" required></label><label class="field"><span>Change to</span><select name="status"><option value="UNAVAILABLE">Unavailable</option><option value="AVAILABLE">Available</option></select></label><label class="field"><span>From <small>(optional)</small></span><input name="startTime" type="time"></label><label class="field"><span>Until <small>(optional)</small></span><input name="endTime" type="time"></label><label class="field field-span-all"><span>Note <small>(optional)</small></span><input name="note" maxlength="500" placeholder="Vacation, appointment, extra shift"></label><div class="form-submit-row"><button class="button button-primary" type="submit">Add date exception</button><small class="muted">Leave both times blank to apply all day.</small></div></form><div class="availability-list">${overrides || '<div class="availability-empty"><strong>No date exceptions</strong><span>Changes for specific dates will appear here.</span></div>'}</div></article></section>
    <section class="availability-panel assigned-events"><div class="panel-heading"><div><p class="eyebrow">Your event calendar</p><h2>Upcoming assigned events</h2><p class="muted">Event times are shown in ${escapeHTML(data.timezone)}.</p></div></div><div class="availability-list">${assigned || '<div class="availability-empty"><strong>No upcoming assignments</strong><span>Events assigned to you will appear here.</span></div>'}</div></section>`;
}
function renderSuperAvailability() {
  const data = state.availability;
  if (!data) return;
  const selectedId = state.availabilitySelectedEventId;
  const candidates = state.availabilityCandidates?.candidates || [];
  const candidateById = new Map(candidates.map(person => [person.id, person]));
  const options = state.availabilityEvents.map(event => `<option value="${escapeHTML(event.id)}" ${event.id === selectedId ? 'selected' : ''}>${escapeHTML(prettyDate(event.event_date))} / ${escapeHTML(event.name)}</option>`).join('');
  const roster = data.crew.map(person => {
    const candidate = candidateById.get(person.id);
    const availabilityStatus = candidate?.conflicts.length ? 'CONFLICT' : candidate?.availability.status || (person.active ? '' : 'INACTIVE');
    const statusLabel = availabilityStatus ? availabilityStatus.replaceAll('_', ' ') : 'Select an event';
    const statusTone = availabilityStatus === 'AVAILABLE' ? 'good' : ['INACTIVE', 'UNAVAILABLE', 'PARTIAL', 'NOT_SET', 'INCOMPLETE_EVENT', 'CONFLICT'].includes(availabilityStatus) ? 'warn' : '';
    const weekly = weekdays.map((day, index) => {
      const hours = person.rules.filter(rule => rule.weekday === index).map(rule => `${escapeHTML(rule.start_time)}–${escapeHTML(rule.end_time)}`).join(', ');
      return `<div class="weekly-day"><span>${day.slice(0, 3)}</span><strong>${hours || '—'}</strong></div>`;
    }).join('');
    const exceptions = person.overrides.slice(0, 3).map(item => `<span class="roster-detail"><b>${escapeHTML(prettyDate(item.event_date))}</b> ${item.status === 'AVAILABLE' ? 'Extra availability' : 'Unavailable'}${item.start_time ? ` · ${escapeHTML(item.start_time)}–${escapeHTML(item.end_time)}` : ' · All day'}${item.note ? ` · ${escapeHTML(item.note)}` : ''}</span>`).join('');
    const upcoming = person.assignments.slice(0, 2).map(item => `<span class="roster-detail"><b>${escapeHTML(prettyDate(item.event_date))}</b> ${escapeHTML(item.event_name)}${item.setup_time ? ` · ${escapeHTML(item.setup_time)}–${escapeHTML(item.event_end_time || item.event_start_time || '')}` : ''}</span>`).join('');
    const initials = person.name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase();
    const searchText = `${person.name} ${person.role} ${person.admin_name || ''}`.toLowerCase();
    const hasSchedule = person.rules.length > 0 || person.overrides.length > 0;
    return `<article class="crew-availability-card" data-search="${escapeHTML(searchText)}" data-active="${person.active}" data-linked="${Boolean(person.user_id)}" data-scheduled="${hasSchedule}">
      <div class="roster-card-header"><div class="roster-person"><span class="roster-avatar" aria-hidden="true">${escapeHTML(initials)}</span><div><strong>${escapeHTML(person.name)}</strong><span>${escapeHTML(person.role || 'Crew member')}</span></div></div><div class="roster-badges"><span class="status-chip ${person.active ? 'good' : 'warn'}">${person.active ? 'Active' : 'Inactive'}</span><span class="status-chip ${person.user_id ? 'good' : 'warn'}">${person.user_id ? `Admin · ${escapeHTML(person.admin_name || 'Linked')}` : 'No Admin linked'}</span><span class="status-chip ${statusTone}">${escapeHTML(statusLabel)}</span></div></div>
      <div class="roster-schedule-block"><div class="roster-section-title"><strong>Weekly availability</strong><span>${person.rules.length} repeating window${person.rules.length === 1 ? '' : 's'}</span></div><div class="weekly-schedule">${weekly}</div></div>
      <div class="roster-card-details"><div class="roster-detail-block"><div class="roster-section-title"><strong>Date exceptions</strong><span>${person.overrides.length}</span></div>${exceptions || '<span class="roster-detail">No upcoming exceptions</span>'}${person.overrides.length > 3 ? `<span class="roster-detail">And ${person.overrides.length - 3} more exceptions</span>` : ''}</div><div class="roster-detail-block"><div class="roster-section-title"><strong>Upcoming assignments</strong><span>${person.assignments.length}</span></div>${upcoming || '<span class="roster-detail">No assigned events</span>'}${person.assignments.length > 2 ? `<span class="roster-detail">And ${person.assignments.length - 2} more events</span>` : ''}</div></div>
    </article>`;
  }).join('');
  const activeCrew = data.crew.filter(person => person.active).length;
  const needsLink = data.crew.filter(person => person.active && !person.user_id).length;
  const noSchedule = data.crew.filter(person => person.active && !person.rules.length && !person.overrides.length).length;
  const setupNeeded = data.crew.filter(person => person.active && (!person.user_id || (!person.rules.length && !person.overrides.length))).length;
  const availableCount = candidates.filter(person => person.active && person.availability.status === 'AVAILABLE' && !person.conflicts.length).length;
  const needsReview = candidates.filter(person => person.active && (person.conflicts.length || !['AVAILABLE', 'INACTIVE'].includes(person.availability.status))).length;
  const candidateEvent = state.availabilityCandidates?.event;
  $('#availabilityView').innerHTML = `<div class="page-head availability-head"><div><p class="eyebrow">Staff planning <span class="eyebrow-separator">/</span> ${escapeHTML(data.timezone)}</p><h1>Crew availability</h1><p class="muted">Compare crew schedules with event hours, identify gaps, and manage assignments.</p></div></div>
    <div class="availability-summary"><article><span>Active crew</span><strong>${activeCrew}</strong><small>${data.crew.length} crew profiles</small></article><article><span>Available for event</span><strong>${candidateEvent ? availableCount : '—'}</strong><small>${candidateEvent ? `of ${activeCrew} active crew` : 'Choose an event below'}</small></article><article><span>Needs review</span><strong>${candidateEvent ? needsReview : '—'}</strong><small>${candidateEvent ? 'Unavailable or incomplete hours' : 'Availability check pending'}</small></article><article><span>Setup needed</span><strong>${setupNeeded}</strong><small>${noSchedule} schedules · ${needsLink} Admin links</small></article></div>
    <section class="availability-panel assignment-panel"><div class="panel-heading"><div><p class="eyebrow">Event staffing</p><h2>Assign crew to an event</h2><p class="muted">Availability covers setup through event end. Overlapping event assignments are blocked.</p></div></div><label class="field event-select-field"><span>Upcoming event</span><select id="availabilityEventSelect"><option value="">Choose an event</option>${options}</select></label>${candidateEvent ? `<div class="selected-event-summary"><div><span class="eyebrow">Selected event</span><strong>${escapeHTML(candidateEvent.name)}</strong></div><span>${escapeHTML(prettyDate(candidateEvent.event_date))}</span><span>${escapeHTML(candidateEvent.setup_time || candidateEvent.event_start_time || 'Setup time not set')}–${escapeHTML(candidateEvent.event_end_time || 'End time not set')}</span><span>${escapeHTML(candidateEvent.function_room || 'Room not set')}</span><span class="status-chip">${escapeHTML(state.availabilityEvents.find(item => item.id === selectedId)?.status?.replaceAll('_', ' ') || 'Scheduled')}</span></div>` : ''}${selectedId && state.availabilityCandidates ? `<form id="crewAssignmentForm" data-event-id="${escapeHTML(selectedId)}"><div class="candidate-list">${candidates.map(person => {
      const conflict = person.conflicts.length > 0; const checked = person.assigned; const canSelect = person.active && !conflict; const needsOverride = checked && person.availability.status !== 'AVAILABLE';
      return `<article class="candidate-row"><label class="candidate-select"><input type="checkbox" name="crewId" value="${escapeHTML(person.id)}" data-assignment-choice data-availability-status="${escapeHTML(person.availability.status)}" ${checked ? 'checked' : ''} ${canSelect ? '' : 'disabled'}><span><strong>${escapeHTML(person.name)}</strong>${person.admin_name ? `<small>${escapeHTML(person.admin_name)}</small>` : '<small>No linked Admin login</small>'}</span></label><div class="candidate-status"><span class="status-chip ${person.availability.status === 'AVAILABLE' ? 'good' : person.availability.status === 'INACTIVE' || conflict ? 'warn' : ''}">${escapeHTML(person.availability.status.replaceAll('_', ' '))}</span><small>${escapeHTML(person.availability.reason || '')}${conflict ? ` Conflicts with ${escapeHTML(person.conflicts.map(item => item.eventName).join(', '))}.` : ''}</small></div><label class="field candidate-override" ${checked && person.availability.status !== 'AVAILABLE' ? '' : 'hidden'}><span>Override reason</span><input name="overrideReason_${escapeHTML(person.id)}" data-override-reason="${escapeHTML(person.id)}" value="${escapeHTML(person.override_reason || '')}" placeholder="Required for unavailable or not set" ${needsOverride ? 'required' : ''}></label></article>`;
    }).join('') || '<div class="availability-empty"><strong>No crew members to show</strong><span>Add crew profiles to start assigning people.</span></div>'}</div><div class="form-submit-row assignment-submit"><button class="button button-primary" type="submit">Save crew assignments</button><span class="muted">${candidates.filter(person => person.assigned).length} currently assigned</span></div></form>` : state.availabilityCandidatesLoading ? '<div class="availability-loading"><span class="loading-spinner" aria-hidden="true"></span>Checking crew schedules…</div>' : '<div class="availability-empty"><strong>Select an event</strong><span>Choose an upcoming event to check coverage and manage assignments.</span></div>'}</section>
    <section class="availability-panel roster-panel"><div class="panel-heading"><div><p class="eyebrow">Crew directory</p><h2>Schedule overview</h2><p class="muted">Weekly hours, date exceptions, account links, and upcoming assignments.</p></div><span id="availabilityCrewCount" class="status-chip">${data.crew.length} crew members</span></div><div class="roster-tools"><label class="field"><span>Search crew</span><input id="availabilityCrewSearch" type="search" value="${escapeHTML(state.availabilityCrewSearch)}" placeholder="Name, role, or Admin account"></label><label class="field"><span>Filter</span><select id="availabilityCrewFilter"><option value="ALL" ${state.availabilityCrewFilter === 'ALL' ? 'selected' : ''}>All crew</option><option value="NEEDS_SETUP" ${state.availabilityCrewFilter === 'NEEDS_SETUP' ? 'selected' : ''}>Needs setup</option><option value="NO_SCHEDULE" ${state.availabilityCrewFilter === 'NO_SCHEDULE' ? 'selected' : ''}>No schedule</option><option value="UNLINKED" ${state.availabilityCrewFilter === 'UNLINKED' ? 'selected' : ''}>No Admin link</option><option value="INACTIVE" ${state.availabilityCrewFilter === 'INACTIVE' ? 'selected' : ''}>Inactive</option></select></label></div><div class="crew-availability-list">${roster || '<div class="availability-empty"><strong>No crew profiles yet</strong><span>Add a profile in the Crew section to start scheduling.</span></div>'}</div><div id="availabilityRosterEmpty" class="availability-empty" hidden><strong>No matching crew</strong><span>Try a different search or filter.</span></div></section>`;
  filterAvailabilityRoster();
}
function filterAvailabilityRoster() {
  const list = $('#availabilityView .crew-availability-list');
  if (!list) return;
  const query = (state.availabilityCrewSearch || '').trim().toLowerCase();
  const filter = state.availabilityCrewFilter || 'ALL';
  let visible = 0;
  const cards = $$('.crew-availability-card', list);
  cards.forEach(card => {
    const matchesQuery = !query || card.dataset.search.includes(query);
    const matchesFilter = filter === 'ALL'
      || (filter === 'NEEDS_SETUP' && card.dataset.active === 'true' && (card.dataset.linked !== 'true' || card.dataset.scheduled !== 'true'))
      || (filter === 'NO_SCHEDULE' && card.dataset.active === 'true' && card.dataset.scheduled !== 'true')
      || (filter === 'UNLINKED' && card.dataset.active === 'true' && card.dataset.linked !== 'true')
      || (filter === 'INACTIVE' && card.dataset.active !== 'true');
    card.hidden = !(matchesQuery && matchesFilter);
    if (!card.hidden) visible++;
  });
<<<<<<< HEAD
  if (view === 'events') loadEvents(state.showHistory);
  if (view === 'equipment') loadEquipment();
  if (view === 'reports') renderReports();
  if (view === 'qrgallery') loadQRGallery();
=======
  const count = $('#availabilityCrewCount');
  if (count) count.textContent = `${visible} of ${cards.length} crew`;
  const empty = $('#availabilityRosterEmpty');
  if (empty) empty.hidden = cards.length === 0 || visible > 0;
}function renderCrewPicker(selectedIds = []) {
  const selected = new Set(selectedIds);
  const choices = state.crew.filter(person => person.active || selected.has(person.id));
  if (!choices.length) return '<p class="muted">Add active crew members in the Crew registry to assign them to events.</p>';
  return `<div class="crew-picker-list">${choices.map(person => `<label class="crew-option"><input type="checkbox" name="onCallCrewIds" value="${escapeHTML(person.id)}" ${selected.has(person.id) ? 'checked' : ''}><span><strong>${escapeHTML(person.name)}</strong>${person.role ? `<small>${escapeHTML(person.role)}${person.active ? '' : ' / Inactive'}</small>` : !person.active ? '<small>Inactive</small>' : ''}</span></label>`).join('')}</div>`;
}
function crewPhotoSrc(value) {
  if (!value) return '';
  return /^https?:\/\//i.test(value) ? value : `/media/${encodeURIComponent(value)}`;
}
function renderCrew() {
  const photoInput = '<div class="field"><label>Profile picture</label><input name="photo" type="file" accept="image/png,image/jpeg,image/webp"><small class="muted">PNG, JPEG, or WebP; maximum 5 MB.</small></div>';
  const adminOptions = (selected = '') => `<label class="field">Linked Admin account<select name="userId"><option value="">No linked account</option>${state.users.filter(user => user.role === 'ADMIN' && user.active).map(user => `<option value="${escapeHTML(user.id)}" ${user.id === selected ? 'selected' : ''}>${escapeHTML(user.display_name || user.username)}</option>`).join('')}</select></label>`;
  $('#crewView').innerHTML = `<div class="page-head"><div><p class="eyebrow">Staffing management</p><h1>On-call crew</h1><p class="muted">Maintain crew profiles and link Admin accounts so each person can manage their own availability.</p></div><span class="status-chip">${state.crew.length} crew profiles</span></div>
    <section class="crew-create-panel"><div class="panel-heading"><div><p class="eyebrow">Crew directory</p><h2>Add a crew member</h2><p class="muted">An Admin link enables self-service schedule updates. Each Admin account can be linked to one crew profile.</p></div></div><form id="crewCreateForm" class="event-create" enctype="multipart/form-data"><div class="field"><label>Name</label><input name="name" required placeholder="Full name"></div><div class="field"><label>Role or specialty</label><input name="role" placeholder="Audio technician"></div><div class="field"><label>Phone</label><input name="phone" type="tel" placeholder="Optional contact number"></div>${adminOptions()}${photoInput}<button class="button button-primary">Add crew member</button></form></section>
    <div class="crew-directory-heading"><div><h2>Crew directory</h2><p class="muted">Edit profile details, account link, and assignment eligibility.</p></div></div><div class="crew-admin-list">${state.crew.map(person => {
      const photo = crewPhotoSrc(person.photo_url);
      return `<article class="crew-admin-card"><div class="crew-admin-profile">${photo ? `<img src="${escapeHTML(photo)}" alt="${escapeHTML(person.name)}">` : '<span class="crew-avatar">AV</span>'}<div><h2>${escapeHTML(person.name)}</h2><span class="crew-profile-subtitle">${escapeHTML(person.role || 'Crew member')}${person.phone ? ` · ${escapeHTML(person.phone)}` : ''}</span><div class="crew-badges"><span class="status-chip ${person.active ? 'good' : 'warn'}">${person.active ? 'Active' : 'Inactive'}</span><span class="status-chip ${person.user_id ? 'good' : 'warn'}">${person.user_id ? 'Admin linked' : 'No login linked'}</span></div></div></div>
        <form class="crew-edit-form" data-crew-id="${escapeHTML(person.id)}" enctype="multipart/form-data"><label class="field">Name<input name="name" value="${escapeHTML(person.name)}" required></label><label class="field">Role<input name="role" value="${escapeHTML(person.role)}"></label><label class="field">Phone<input name="phone" value="${escapeHTML(person.phone)}"></label>${adminOptions(person.user_id || '')}${photoInput}${photo ? '<label class="toggle-label"><input name="removePhoto" type="checkbox" value="true"> Remove current photo</label>' : ''}<label class="toggle-label"><input name="active" type="checkbox" ${person.active ? 'checked' : ''}> Active for new event assignments</label><button class="button button-primary" type="submit">Save profile</button></form></article>`;
    }).join('') || '<div class="empty-state">No crew members yet.</div>'}</div>`;
>>>>>>> testing
}

async function loadEvents(completed = false) {
  try {
    if (state.loadingEvents) return;
    state.loadingEvents = true;
    const query = new URLSearchParams({ limit: '50', offset: '0', ...(completed ? { completed: '1' } : {}), ...state.eventFilters });
    const [response, dashboard] = await Promise.all([api(`/api/events?${query}`), api('/api/dashboard/summary')]);
    state.events = response.events || response; // backward compat
    state.eventsTotal = response.total ?? state.events.length;
    state.eventsHasMore = Boolean(response.hasMore);
    state.dashboard = dashboard;
    if (state.currentEventId) await loadEventDetail(state.currentEventId);
    else renderEvents();
  } catch (error) {
    notify(error.message);
    if (state.user && state.view === 'events' && !state.currentEventId) $('#eventsView').innerHTML = `<div class="empty-state"><strong>Events could not be loaded.</strong><p>${escapeHTML(error.message)}</p><button class="button button-primary" data-retry-events type="button">Try again</button></div>`;
  } finally { state.loadingEvents = false; }
}

async function loadMoreEvents() {
  if (!state.eventsHasMore || state.loadingEvents) return;
  state.loadingEvents = true;
  try {
    const query = new URLSearchParams({ limit: '50', offset: String(state.events.length), ...(state.showHistory ? { completed: '1' } : {}), ...state.eventFilters });
    const response = await api(`/api/events?${query}`);
    state.events = [...state.events, ...(response.events || response)];
    state.eventsTotal = response.total ?? state.events.length;
    state.eventsHasMore = Boolean(response.hasMore);
    renderEvents();
  } catch (error) { notify(error.message); }
  finally { state.loadingEvents = false; }
}

async function loadAllReportEvents() {
  try {
    const collected = [];
    let offset = 0;
    let hasMore = true;
    while (hasMore) {
      const response = await api(`/api/events?${new URLSearchParams({ completed: '1', limit: '200', offset: String(offset) })}`);
      const page = response.events || response;
      collected.push(...page);
      hasMore = Boolean(response.hasMore);
      offset += page.length;
      if (!page.length) break;
    }
    state.reportEvents = collected;
    renderReports();
    focusCurrentHeading();
  } catch (error) {
    notify(error.message);
    $('#reportsView').innerHTML = `<div class="empty-state"><strong>Event exports could not be loaded.</strong><p>${escapeHTML(error.message)}</p><button class="button button-primary" data-view="reports" type="button">Try again</button></div>`;
  }
}

async function loadEquipment() {
  try {
<<<<<<< HEAD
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
=======
    const query = new URLSearchParams({ limit: '50', offset: '0', ...(state.equipmentSearch ? { search: state.equipmentSearch } : {}) });
    const [equipRes, categories] = await Promise.all([api(`/api/equipment?${query}`), api('/api/categories')]);
    state.equipment = equipRes.equipment || equipRes; // backward compat
    state.equipmentTotal = equipRes.total ?? state.equipment.length;
    state.equipmentHasMore = Boolean(equipRes.hasMore);
>>>>>>> testing
    state.categories = categories;
    if (state.view === 'equipment') renderEquipment(state.equipmentSearch);
    if (state.currentEventId) renderEventDetail();
  } catch (error) { notify(error.message); if (state.view === 'equipment') $('#equipmentView').innerHTML = `<div class="empty-state"><strong>Equipment could not be loaded.</strong><p>${escapeHTML(error.message)}</p><button class="button button-primary" data-view="equipment" type="button">Try again</button></div>`; }
}

async function loadMoreEquipment() {
  if (!state.equipmentHasMore) return;
  try {
    const query = new URLSearchParams({ limit: '50', offset: String(state.equipment.length), ...(state.equipmentSearch ? { search: state.equipmentSearch } : {}) });
    const response = await api(`/api/equipment?${query}`);
    state.equipment = [...state.equipment, ...(response.equipment || response)];
    state.equipmentTotal = response.total ?? state.equipment.length;
    state.equipmentHasMore = Boolean(response.hasMore);
    renderEquipment(state.equipmentSearch);
  } catch (error) { notify(error.message); }
}

<<<<<<< HEAD
=======
async function loadAllEquipmentForSort() {
  try {
    const collected = [];
    let offset = 0;
    let hasMore = true;
    while (hasMore) {
      const query = new URLSearchParams({ limit: '200', offset: String(offset), ...(state.equipmentSearch ? { search: state.equipmentSearch } : {}) });
      const response = await api(`/api/equipment?${query}`);
      const page = response.equipment || response;
      collected.push(...page);
      offset += page.length;
      hasMore = Boolean(response.hasMore);
      if (!page.length) break;
    }
    state.equipment = collected;
    state.equipmentTotal = collected.length;
    state.equipmentHasMore = false;
    renderEquipment(state.equipmentSearch);
  } catch (error) { notify(error.message); }
}

>>>>>>> testing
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
<<<<<<< HEAD
  } catch (error) { notify(error.message); }
=======
  } catch (error) { notify(error.message); if (state.view === 'qrgallery') $('#qrgalleryView').innerHTML = `<div class="empty-state"><strong>QR gallery could not be loaded.</strong><p>${escapeHTML(error.message)}</p><button class="button button-primary" data-view="qrgallery" type="button">Try again</button></div>`; }
>>>>>>> testing
}

function qrSvg(itemId) {
  if (!window.qrcode) return null;
  const qr = window.qrcode(0, 'M');
  qr.addData(itemId);
  qr.make();
  return qr.createSvgTag(4, 0);
}

function renderQRGallery(filter = '') {
<<<<<<< HEAD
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
=======
  const normalizedFilter = filter.trim().toLowerCase();
  const visible = state.qrGallery.filter(item => `${item.id} ${item.name} ${item.category}`.toLowerCase().includes(normalizedFilter));
  const cards = visible.map(item => {
    const svg = qrSvg(item.id);
    const photo = item.image_filename
      ? `<img src="/media/${escapeHTML(item.image_filename)}" alt="${escapeHTML(item.name)}" loading="lazy">`
      : '<span aria-hidden="true">AV</span>';
    return `<article class="qr-card">
      <div class="qr-card-code">${svg || '<span class="qr-unavailable">QR code unavailable</span>'}</div>
      <div class="qr-card-details"><div class="qr-card-photo">${photo}</div><div class="qr-card-info">
        <span class="qr-card-id">${escapeHTML(item.id)}</span>
        <h2>${escapeHTML(item.name)}</h2>
        <span class="qr-card-category">${escapeHTML(item.category)}</span>
      </div></div>
      <div class="qr-card-actions"><button class="button button-small button-dark" data-download-qr="${escapeHTML(item.id)}" type="button">Download SVG</button></div>
    </article>`;
  }).join('');

  const empty = normalizedFilter
    ? '<div class="empty-state"><strong>No equipment matches this search.</strong><p>Try another item name, ID, or category.</p></div>'
    : '<div class="empty-state"><strong>No QR codes yet.</strong><p>Add equipment to the register to create QR labels.</p><button class="button button-primary" data-view="equipment" type="button">Go to Equipment</button></div>';

  $('#qrgalleryView').innerHTML = `<div class="qr-gallery-page">
    <header class="qr-gallery-header"><div><p class="eyebrow">Equipment labels</p><h1>QR Gallery</h1><p class="muted">View, download, or print a QR label for each active equipment item.</p></div>
      <div class="qr-gallery-total"><strong>${visible.length}</strong><span>${normalizedFilter ? `of ${state.qrGalleryTotal} items` : 'equipment items'}</span></div>
    </header>
    <section class="qr-gallery-toolbar" aria-label="QR Gallery controls"><label class="qr-gallery-search"><span>Find equipment</span><input id="qrGallerySearch" type="search" value="${escapeHTML(filter)}" placeholder="Search by ID, name, or category" aria-label="Search QR gallery"></label><button class="button button-dark qr-print-button" data-print-qr type="button">Print all labels</button></section>
    ${visible.length ? `<div class="qr-gallery-grid">${cards}</div>` : empty}
  </div>`;
>>>>>>> testing
}

async function loadEventDetail(eventId) {
  try {
    state.currentEventId = eventId;
    state.eventDetail = await api(`/api/events/${encodeURIComponent(eventId)}`);
    state.phase = state.eventDetail.event.completed || state.eventDetail.event.status === 'COMPLETED' ? 'post' : 'pre';
    renderEventDetail();
  } catch (error) {
    notify(error.message);
    $('#eventsView').innerHTML = `<div class="empty-state"><strong>Event details could not be loaded.</strong><p>${escapeHTML(error.message)}</p><button class="button button-primary" data-retry-event="${escapeHTML(eventId)}" type="button">Try again</button><button class="button" data-back-events data-history="${state.showHistory}" type="button">Back to events</button></div>`;
  }
}

function renderEvents() {
  const target = $('#eventsView');
  const statusOptions = state.showHistory ? ['COMPLETED'] : ['DRAFT', 'UPCOMING', 'IN_PROGRESS', 'CANCELLED'];
  target.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">Show operations / 01</p><h1>Events</h1></div><div class="page-date">${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</div></div>
    <section class="dashboard-summary"><article><span>Upcoming</span><strong>${state.dashboard?.upcomingEvents ?? '--'}</strong></article><article><span>In progress</span><strong>${state.dashboard?.inProgressEvents ?? '?'}</strong></article><article><span>Incomplete checklists</span><strong>${state.dashboard?.incompleteChecklists ?? '?'}</strong></article><article><span>Equipment issues</span><strong>${state.dashboard?.equipmentIssues ?? '?'}</strong></article><article><span>Unassigned events</span><strong>${state.dashboard?.unassignedEvents ?? '?'}</strong></article></section>
    ${!state.showHistory && state.user?.role === 'SUPER_ADMIN' ? `
    <details class="event-create-disclosure"><summary>Create event</summary><form id="eventCreateForm" class="event-create">
      <div class="field"><label for="eventName">Event name</label><input id="eventName" name="name" maxlength="160" placeholder="e.g. North Hall Gala" required></div>
      <div class="field"><label for="eventDate">Event date</label><input id="eventDate" name="date" type="date" value="${localDateValue()}" required></div>
      <div class="field"><label>Client Organizer (optional)</label><input name="organizer" maxlength="160"></div>
      <div class="field"><label>Function Room</label><input name="functionRoom" maxlength="160" required></div>
      <div class="field"><label>Package Type</label><input name="clientPackage" maxlength="160" required></div>
      <div class="field"><label>AV Lead / Technical in Charge</label><input name="avLead" maxlength="160" required></div>
      <div class="field"><label>Number of On-call Crew</label><input name="onCallCount" type="number" min="0" value="0" required></div>
      <fieldset class="crew-picker"><legend>Assigned Crew Members</legend><p class="muted">Select every crew member assigned to this event.</p>${renderCrewPicker()}</fieldset>
      <div class="field"><label>Setup Time</label><input name="setupTime" type="time" required></div>
      <div class="field"><label>Event Start Time</label><input name="eventStartTime" type="time" required></div>
      <div class="field"><label>Event End Time</label><input name="eventEndTime" type="time" required></div>
      <div class="field"><label>Equipment Scan Personnel</label><select name="scanPersonnelId"><option value="">Unassigned</option>${state.users.filter(u=>u.role==='ADMIN'&&u.active).map(u=>`<option value="${escapeHTML(u.id)}">${escapeHTML(u.display_name)}</option>`).join('')}</select></div>
      <div class="field"><label>Initial Status</label><select name="status"><option value="UPCOMING">Upcoming</option><option value="DRAFT">Draft</option></select></div>
      <button class="button button-primary" type="submit">+ Create event</button>
    </form></details>` : ''}
    <div class="event-list-toolbar"><div class="event-mode-switch" role="group" aria-label="Event list"><button class="button ${state.showHistory ? '' : 'button-primary'}" data-event-mode="upcoming" aria-pressed="${!state.showHistory}" type="button">Current &amp; upcoming</button><button class="button ${state.showHistory ? 'button-primary' : ''}" data-event-mode="history" aria-pressed="${state.showHistory}" type="button">Event history</button></div><span class="muted">Showing ${state.events.length} of ${state.eventsTotal} events</span></div>
    ${state.events.length ? "" : `<div class="empty-state"><strong>${state.showHistory ? 'No completed events yet.' : 'No upcoming events yet.'}</strong><p>${state.showHistory ? 'Completed event records will appear here.' : 'Scheduled events and their details will appear here.'}</p></div>`}
    <form id="eventFilterForm" class="event-filter-form"><label class="field"><span>Search events</span><input name="q" value="${escapeHTML(state.eventFilters.q || '')}" placeholder="Name, organizer, room"></label><label class="field"><span>From</span><input name="dateFrom" type="date" value="${escapeHTML(state.eventFilters.dateFrom || '')}"></label><label class="field"><span>To</span><input name="dateTo" type="date" value="${escapeHTML(state.eventFilters.dateTo || '')}"></label><label class="field"><span>Room</span><input name="room" value="${escapeHTML(state.eventFilters.room || '')}" placeholder="Any room"></label><label class="field"><span>Status</span><select name="status"><option value="">Any status</option>${statusOptions.map(status=>`<option value="${status}" ${state.eventFilters.status===status?'selected':''}>${status.replaceAll('_',' ')}</option>`).join('')}</select></label>${state.user?.role==='SUPER_ADMIN'?`<label class="field"><span>Crew member</span><select name="crewId"><option value="">Any crew member</option>${state.crew.filter(person=>person.active).map(person=>`<option value="${escapeHTML(person.id)}" ${state.eventFilters.crewId===person.id?'selected':''}>${escapeHTML(person.name)}</option>`).join('')}</select></label><label class="field"><span>Scan personnel</span><select name="scanPersonnelId"><option value="">Anyone</option>${state.users.filter(user=>user.role==='ADMIN'&&user.active).map(user=>`<option value="${escapeHTML(user.id)}" ${state.eventFilters.scanPersonnelId===user.id?'selected':''}>${escapeHTML(user.display_name)}</option>`).join('')}</select></label>`:''}<button class="button button-primary" type="submit">Filter</button><button class="button" data-clear-event-filters type="button">Clear</button></form>
    <div class="event-grid">
      ${ (state.showCompletedOnly ? state.events.filter(e => e.kit_count > 0 && e.post_count >= e.kit_count) : state.events).map((event) => `
        <button class="event-card" data-open-event="${escapeHTML(event.id)}" type="button">
          <div class="event-card-top"><div><p class="eyebrow">${escapeHTML(prettyDate(event.event_date))}</p><h2>${escapeHTML(event.name)}</h2></div><span class="status-chip ${event.status==='COMPLETED'?'good':event.status==='CANCELLED'?'warn':''}">${escapeHTML((event.status || 'UPCOMING').replaceAll('_',' '))}</span></div>
          <div class="event-stats"><span><b>${event.pre_count}/${event.kit_count}</b>Units deployed</span><span><b>${event.post_count}/${event.pre_count}</b>Units returned</span><span><b>${escapeHTML(event.assigned_crew_names || 'Unassigned')}</b>Crew</span></div>
        </button>`).join('')}</div>`;
  if (state.user?.role === 'SUPER_ADMIN') target.querySelector('#eventFilterForm')?.remove();
  if (state.eventsHasMore) target.insertAdjacentHTML('beforeend', '<div class="load-more-wrap"><button class="button" data-load-more-events type="button">Load more events</button></div>');
}

function kitSelectOptions() {
  return state.events.filter((event) => event.id !== state.currentEventId)
    .map((event) => `<option value="${escapeHTML(event.id)}">${escapeHTML(event.name)} / ${escapeHTML(event.event_date)}</option>`).join('');
}

function renderEventDetail() {
  const detail = state.eventDetail;
  if (!detail) return;
  const { event, kit, scans, repairs, discrepancies = [] } = detail;
  const scannedCount = kit.filter((item) => state.phase === 'pre' ? item.pre_scan_id : item.post_scan_id).length;
  const issueCount = kit.filter((item) => (state.phase === 'pre' ? item.pre_issue : item.post_issue)).length;
  const missingCount = state.phase === 'post' ? kit.filter((item) => item.pre_scan_id && !item.post_scan_id).length : 0;
  const hasPendingReturn = kit.some(item => item.pre_scan_id && !item.post_scan_id);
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
<<<<<<< HEAD
      <div class="scan-cell"><b>${scanId ? escapeHTML(prettyTime(scannedAt)) : (missing ? (state.phase === 'post' ? '<span class="status-chip good">In Use</span>' : '<span class="status-chip warn">Missing</span>') : 'Not scanned')}</b>${hasIssue ? `<span class="status-chip warn">Issue · ${escapeHTML(note || 'Flagged')}</span>` : state.phase === 'post' && item.post_condition ? `<span class="status-chip ${item.post_condition === 'Good' ? 'good' : 'warn'}">${escapeHTML(item.post_condition)}</span>` : ''}</div>
=======
      <div class="scan-cell"><b>${scanId ? escapeHTML(prettyTime(scannedAt)) : (missing ? (state.phase === 'post' ? '<span class="status-chip good">In Use</span>' : '<span class="status-chip warn">Missing</span>') : 'Not scanned')}</b>${hasIssue ? `<span class="status-chip warn">Issue / ${escapeHTML(note || 'Flagged')}</span>` : state.phase === 'post' && item.post_condition ? `<span class="status-chip ${item.post_condition === 'Good' ? 'good' : 'warn'}">${escapeHTML(item.post_condition)}</span>` : ''}</div>
>>>>>>> testing
      <div class="scan-cell"><b>${state.phase === 'pre' ? (item.post_scanned_at ? 'Post returned' : 'Post pending') : (item.pre_scanned_at ? `Pre: ${escapeHTML(prettyTime(item.pre_scanned_at))}` : 'No pre scan')}</b>${item.post_condition && state.phase === 'pre' ? escapeHTML(item.post_condition) : ''}</div>
      <div class="check-actions">${issueScanId ? `<button class="button button-small" data-repair="${escapeHTML(item.id)}" data-scan-id="${issueScanId}" data-note="${escapeHTML(issueNote || '')}" type="button">+ Repair</button>` : ''}</div>
    </article>`;
  }).join('');
  const repairRows = repairs.map((repair) => `<div class="repair-row">
    <div><span class="item-id">${escapeHTML(repair.equipment_id)}</span><strong>${escapeHTML(repair.equipment_name)}</strong></div>
    <div><strong>${escapeHTML(repair.repaired_by)} / ${escapeHTML(prettyTime(repair.repaired_at))}</strong><p>Issue: ${escapeHTML(repair.issue)}</p><p>Work: ${escapeHTML(repair.work_performed)}</p></div>
    <div><span class="status-chip ${repair.needs_attention ? 'warn' : 'good'}">${repair.needs_attention ? 'Needs attention' : 'Resolved'}</span></div>
  </div>`).join('');
  const lastScan = scans.find((scan) => scan.phase === state.phase);
  const canScan = state.user?.role === 'SUPER_ADMIN' || (state.user?.role === 'ADMIN' && event.scan_personnel_id === state.user.id);
  const canManage = state.user?.role === 'SUPER_ADMIN';
  const canReview = state.user?.role === 'SUPER_ADMIN' || (state.user?.role === 'ADMIN' && event.scan_personnel_id === state.user.id);
  const assignedCrewNames = (event.on_call_crew || []).map(person => person.name).join(', ') || 'Unassigned';
  const openDiscrepancies = discrepancies.filter(item => item.resolution === 'OPEN');
  const resolvedDiscrepancies = discrepancies.filter(item => item.resolution !== 'OPEN');
  const discrepancySection = canReview && discrepancies.length ? `<section class="discrepancy-event-section"><div class="page-head"><div><p class="eyebrow">Manager review</p><h2>Discrepancies</h2><p class="muted">Deployed items without a return scan require a manager decision.</p></div><span class="status-chip ${openDiscrepancies.length ? 'warn' : 'good'}">${openDiscrepancies.length} open</span></div>${openDiscrepancies.length ? `<div class="discrepancy-list">${openDiscrepancies.map(item => `<article class="discrepancy-card"><div class="discrepancy-info"><strong>${escapeHTML(item.equipment_id)} / ${escapeHTML(item.equipment_name)}</strong><span>${escapeHTML(item.category)} / Deployed ${escapeHTML(prettyTime(item.detected_at))}${item.returned_at ? ` / Returned ${escapeHTML(prettyTime(item.returned_at))}` : ' / Not returned'}</span></div><form class="discrepancy-review-form" data-event-id="${escapeHTML(event.id)}" data-equipment-id="${escapeHTML(item.equipment_id)}"><label class="field"><span>Review outcome</span><select name="resolution"><option value="CONFIRMED_LOST">Confirmed lost</option><option value="RETURNED_LATE">Returned late</option><option value="DATA_ENTRY_ERROR">Data entry error</option><option value="OTHER">Other</option></select></label><label class="field"><span>Manager note</span><textarea name="note" maxlength="1000" placeholder="Add context for the audit trail"></textarea></label><button class="button button-primary" type="submit">Resolve</button></form></article>`).join('')}</div>` : '<p class="muted">All discrepancies for this event have been reviewed.</p>'}${resolvedDiscrepancies.length ? `<details class="discrepancy-history"><summary>Resolved discrepancies (${resolvedDiscrepancies.length})</summary>${resolvedDiscrepancies.map(item => `<article><strong>${escapeHTML(item.equipment_id)} / ${escapeHTML(item.equipment_name)}</strong><span>${escapeHTML(item.resolution.replaceAll('_', ' '))} / ${escapeHTML(item.resolved_by_name || 'Manager')} / ${escapeHTML(prettyTime(item.resolved_at))}</span><p>${escapeHTML(item.resolution_note || 'No note added.')}</p></article>`).join('')}</details>` : ''}</section>` : '';

  $('#eventsView').innerHTML = `
<<<<<<< HEAD
    <div class="page-head">
      <div><button class="button back-button" data-back-events data-history="${state.showHistory}" type="button">← All events</button><p class="eyebrow">${escapeHTML(prettyDate(event.event_date))} / Event kit</p><h1>${escapeHTML(event.name)}</h1><div class="event-meta"><span><b>On-call:</b> ${escapeHTML(event.on_call_names || '—')} (${Number(event.on_call_count || 0)})</span><span><b>Package:</b> ${escapeHTML(event.client_package || '—')}</span><span><b>Room:</b> ${escapeHTML(event.function_room || '—')}</span></div></div>
      <div class="event-toolbar">${state.showHistory ? `<button class="button button-dark" data-print-event type="button">Print Event</button>` : `<button class="button" data-edit-event type="button">Edit event</button><a class="button" href="/api/events/${encodeURIComponent(event.id)}/export.csv">↓ Event CSV</a><button class="button button-danger" data-delete-event type="button">Delete event</button>`}</div>
    </div>
    <div class="event-summary"><div class="summary-item"><strong>${kit.filter((item) => item.pre_scan_id).length}/${kit.length}</strong><span>Pre complete</span></div><div class="summary-item"><strong>${kit.filter((item) => item.post_scan_id).length}/${kit.length}</strong><span>Post complete</span></div><div class="summary-item"><strong>${repairs.length}</strong><span>Repairs logged</span></div></div>
    <div class="checklist-toolbar"><div class="phase-switch" role="group" aria-label="Checklist phase"><button class="phase-button ${state.phase === 'pre' ? 'active' : ''}" data-phase="pre" type="button">PRE / Load in</button><button class="phase-button ${state.phase === 'post' ? 'active' : ''}" data-phase="post" type="button">POST / Load out</button></div><span class="phase-count">${scannedCount} scanned · ${issueCount} flagged${missingCount ? ` · ${missingCount} missing` : ''}</span><button class="button button-small" data-undo-scan type="button" ${lastScan ? '' : 'disabled'}>↶ Undo last scan</button></div>
    ${state.showHistory ? '' : `    <form id="scanForm" class="scan-panel">
      <div class="field"><label for="scanId">Scan QR / enter equipment ID</label><div class="scan-id"><input id="scanId" name="equipmentId" autocomplete="off" autocapitalize="characters" placeholder="AUD-001" required><button class="button button-primary" type="submit">Scan</button></div></div>
      <button id="cameraButton" class="button button-dark" type="button">▣ Camera</button>
=======
    <div class="page-head event-detail-head">
      <div><button class="button back-button" data-back-events data-history="${state.showHistory}" type="button">All events</button><p class="eyebrow">${escapeHTML(prettyDate(event.event_date))} / Event kit</p><h1>${escapeHTML(event.name)}</h1><div class="event-meta"><span><b>Organizer:</b> ${escapeHTML(event.organizer || 'N/A')}</span><span><b>AV Lead:</b> ${escapeHTML(event.av_lead || 'N/A')}</span><span><b>On-call crew:</b> ${Number(event.on_call_count || 0)}</span><span><b>Assigned crew members:</b> ${escapeHTML(assignedCrewNames)}</span><span><b>Package:</b> ${escapeHTML(event.client_package || 'N/A')}</span><span><b>Room:</b> ${escapeHTML(event.function_room || 'N/A')}</span><span><b>Setup:</b> ${escapeHTML(event.setup_time || 'N/A')} / <b>Start:</b> ${escapeHTML(event.event_start_time || 'N/A')}</span></div></div>
      <div class="event-toolbar">${state.showHistory ? (canManage ? `<button class="button button-dark" data-print-event type="button">Print Event</button><a class="button" href="/api/events/${encodeURIComponent(event.id)}/export.csv">Download event CSV</a>` : '') : canManage ? `<button class="button" data-edit-event type="button">Edit event</button><a class="button" href="/api/events/${encodeURIComponent(event.id)}/export.csv">Download event CSV</a><button class="button button-danger" data-delete-event type="button">Delete event</button>` : ''}</div>
    </div>
    ${canManage ? `<form id="eventStatusForm" class="event-status-form"><div class="event-current-status"><span>Current status</span><strong>${escapeHTML((event.status || 'UPCOMING').replaceAll('_',' '))}</strong></div><label class="field"><span>Change status</span><select name="status">${['DRAFT','UPCOMING','IN_PROGRESS','COMPLETED','CANCELLED'].map(status => `<option value="${status}" ${event.status===status?'selected':''}>${status.replaceAll('_',' ')}</option>`).join('')}</select></label><button class="button button-primary" type="submit">Update status</button></form>` : `<p class="event-status-line">Status: ${escapeHTML((event.status || 'UPCOMING').replaceAll('_',' '))}</p>`}
    <p class="event-timing"><strong>Schedule:</strong> Setup ${escapeHTML(event.setup_time || 'N/A')} / Start ${escapeHTML(event.event_start_time || 'N/A')} / End ${escapeHTML(event.event_end_time || 'N/A')}</p>
    <div class="event-summary"><div class="summary-item"><strong>${kit.filter((item) => item.pre_scan_id).length}/${kit.length}</strong><span>Units deployed</span></div><div class="summary-item"><strong>${kit.filter((item) => item.post_scan_id).length}/${kit.filter((item) => item.pre_scan_id).length}</strong><span>Units returned</span></div><div class="summary-item"><strong>${repairs.length}</strong><span>Repairs logged</span></div></div>
    ${discrepancySection}
    ${canManage && !state.showHistory ? `<details class="kit-builder"><summary>Manage event equipment checklist</summary><form id="kitForm" class="kit-controls"><label class="field"><span>Add equipment by</span><select id="kitMode" name="mode"><option value="all">All active equipment</option><option value="categories">Category</option><option value="ids">Equipment IDs</option><option value="copy">Copy another event</option></select></label><div data-mode-field="categories" hidden><label class="field"><span>Category</span><select name="category">${categoryOptions}</select></label></div><div data-mode-field="ids" hidden><label class="field"><span>Equipment IDs</span><input name="ids" placeholder="AUD-001, MIC-002"></label></div><div data-mode-field="copy" hidden><label class="field"><span>Copy checklist from</span><select name="sourceEventId">${kitSelectOptions()}</select></label></div><button class="button button-primary" type="submit">Add to checklist</button></form></details>` : ''}
    <div class="checklist-toolbar"><div class="phase-switch" role="group" aria-label="Checklist phase">${event.completed || event.status === 'COMPLETED' ? `<button class="phase-button active" data-phase="post" aria-pressed="true" type="button">POST / Load out</button>` : `<button class="phase-button ${state.phase === 'pre' ? 'active' : ''}" data-phase="pre" aria-pressed="${state.phase === 'pre'}" type="button">PRE / Load in</button><button class="phase-button ${state.phase === 'post' ? 'active' : ''}" data-phase="post" aria-pressed="${state.phase === 'post'}" type="button">POST / Load out</button>`}</div><span class="phase-count">${scannedCount} scanned / ${issueCount} flagged${missingCount ? ` / ${missingCount} missing` : ''}</span>${canScan && !state.showHistory && !event.completed && event.status !== 'COMPLETED' ? `<button class="button button-small" data-undo-scan type="button" ${lastScan ? '' : 'disabled'}>Undo last scan</button>` : ''}</div>
    ${state.showHistory || !canScan || ((event.completed || event.status === 'COMPLETED') && (state.phase !== 'post' || !hasPendingReturn)) ? '' : `    <form id="scanForm" class="scan-panel">
      <button id="cameraButton" class="button button-primary camera-scan-button" type="button">Scan QR with camera</button>
      <details class="manual-scan"><summary>Use a scanner or enter an equipment ID</summary><div class="field"><label for="scanId">Equipment ID</label><div class="scan-id"><input id="scanId" name="equipmentId" autocomplete="off" autocapitalize="characters" placeholder="AUD-001" required><button class="button" type="submit">Record scan</button></div></div></details>
>>>>>>> testing
      <div class="scan-options">
        <label class="toggle-label"><input id="scanIssue" type="checkbox"> Flag issue</label>
        <div class="field scan-note" id="scanNoteWrap" hidden><label for="scanNote">Issue note</label><textarea id="scanNote" placeholder="What should the next person know?"></textarea></div>
        ${state.phase === 'post' ? `<div class="field condition-select"><label for="scanCondition">Return condition</label><select id="scanCondition"><option>Good</option><option>Needs repair</option><option>Faulty</option></select></div>` : ''}
      </div>
<<<<<<< HEAD
      <p class="mobile-scan-help">USB/Bluetooth scanners work here like a keyboard. Press Enter to record each scan.</p>
    </form>
`}
=======
      <p class="mobile-scan-help">Use the camera to scan each QR label. The camera stays open for the next item. You can also use a USB/Bluetooth scanner or enter an ID.</p>
    </form>`}
>>>>>>> testing
    <div class="checklist">${rows}</div>
    <details class="scan-history"><summary>Scan activity and operator attribution</summary><div class="scan-history-list">${scans.map(scan => `<article><time>${escapeHTML(prettyTime(scan.scanned_at))}</time><span class="status-chip">${escapeHTML(scan.phase.toUpperCase())}</span><strong>${escapeHTML(scan.equipment_id)} / ${escapeHTML(scan.equipment_name || '')}</strong><span>${escapeHTML(scan.scanned_by || 'Unknown operator')}${scan.issue ? ` / Issue: ${escapeHTML(scan.note || 'Flagged')}` : ''}</span></article>`).join('') || '<p class="muted">No scans have been recorded.</p>'}</div></details>
    <section class="repair-list"><div class="page-head"><div><p class="eyebrow">Event record</p><h2>Repair log</h2></div></div>${repairRows || '<p class="muted">No repairs recorded for this event.</p>'}</section>`;
}

function renderEquipment(filter = state.equipmentSearch) {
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
<<<<<<< HEAD
    <div class="page-head"><div><p class="eyebrow">Asset register / 02</p><h1>Equipment</h1></div><div class="event-toolbar"><button class="button" data-add-category type="button">＋ Category</button><button class="button button-dark" data-print-labels type="button">▦ Print QR labels</button><button class="button" data-import-excel type="button">Import Excel</button><input id="equipmentImportFile" type="file" accept=".xlsx,.xls" hidden></div></div>
=======
    <div class="page-head"><div><p class="eyebrow">Asset register / 02</p><h1>Equipment</h1></div><div class="event-toolbar"><button class="button" data-add-category type="button">+ Category</button><button class="button button-dark" data-print-labels type="button">Print QR labels</button><button class="button" data-import-excel type="button">Import Excel</button><input id="equipmentImportFile" type="file" accept=".xlsx,.xls" hidden></div></div>
>>>>>>> testing
    <div class="inventory-layout">
      <form id="equipmentForm" class="register-form" enctype="multipart/form-data">
        <h2>Add equipment</h2>
        <div class="field"><label for="equipmentName">Name</label><input id="equipmentName" name="name" maxlength="120" placeholder="Wireless microphone" required></div>
        <div class="field"><label for="equipmentCategory">Category</label><select id="equipmentCategory" name="category" required><option value="">Choose category</option>${state.categories.map((value) => `<option value="${escapeHTML(value)}">${escapeHTML(value)}</option>`).join('')}</select></div>
        <div class="field"><label for="equipmentSerial">Serial number</label><input id="equipmentSerial" name="serialNumber" maxlength="120" placeholder="Optional"></div>
        <div class="field"><label for="equipmentAssetTag">Asset tag</label><input id="equipmentAssetTag" name="assetTag" maxlength="120" placeholder="Optional"></div>
        <div class="field"><label for="equipmentQuantity">Quantity</label><input id="equipmentQuantity" name="quantity" type="number" min="1" max="500" value="1" required></div>
        <div class="field"><label for="equipmentImage">Equipment image</label><div class="file-upload"><label class="file-upload-button" for="equipmentImage">Choose image</label><span id="equipmentImageFileName" class="file-upload-name" aria-live="polite">No image selected</span><input id="equipmentImage" class="file-upload-input" name="image" type="file" accept="image/png,image/jpeg,image/webp"></div><span class="muted">PNG, JPEG or WebP / max 5 MB</span></div>
        <button class="button button-primary" type="submit">+ Add to register</button>
      </form>
<<<<<<< HEAD
      <div><div class="register-tools"><input id="equipmentSearch" type="search" value="${escapeHTML(filter)}" placeholder="Search name, category, serial, tag, or ID" aria-label="Search equipment"><label class="sort-control">Sort<select id="equipmentSort"><option value="name" ${state.equipmentSort === 'name' ? 'selected' : ''}>Name</option><option value="category" ${state.equipmentSort === 'category' ? 'selected' : ''}>Category</option><option value="id" ${state.equipmentSort === 'id' ? 'selected' : ''}>ID</option><option value="serial_number" ${state.equipmentSort === 'serial_number' ? 'selected' : ''}>Serial</option><option value="asset_tag" ${state.equipmentSort === 'asset_tag' ? 'selected' : ''}>Asset tag</option><option value="last_used" ${state.equipmentSort === 'last_used' ? 'selected' : ''}>Last used</option></select></label><button id="equipmentSortDirection" class="icon-button sort-direction" type="button" aria-label="Sort ${state.equipmentSortDirection === 'asc' ? 'descending' : 'ascending'}">${state.equipmentSortDirection === 'asc' ? '↑' : '↓'}</button><span class="status-chip">${state.equipmentTotal} assets</span></div><div class="equipment-list">${visible.map((item) => {
=======
      <div><div class="register-tools"><input id="equipmentSearch" type="search" value="${escapeHTML(filter)}" placeholder="Search name, category, serial, tag, or ID" aria-label="Search equipment"><label class="sort-control"><span>Sort by</span><select id="equipmentSort"><option value="name" ${state.equipmentSort === 'name' ? 'selected' : ''}>Name</option><option value="category" ${state.equipmentSort === 'category' ? 'selected' : ''}>Category</option><option value="id" ${state.equipmentSort === 'id' ? 'selected' : ''}>ID</option><option value="serial_number" ${state.equipmentSort === 'serial_number' ? 'selected' : ''}>Serial</option><option value="asset_tag" ${state.equipmentSort === 'asset_tag' ? 'selected' : ''}>Asset tag</option><option value="last_used" ${state.equipmentSort === 'last_used' ? 'selected' : ''}>Last used</option></select></label><button id="equipmentSortDirection" class="button sort-direction" type="button" aria-label="Change sort to ${state.equipmentSortDirection === 'asc' ? 'descending' : 'ascending'} order">${state.equipmentSortDirection === 'asc' ? 'Ascending' : 'Descending'}</button><span class="status-chip">${state.equipmentTotal} assets</span></div><div class="equipment-list">${visible.map((item) => {
>>>>>>> testing
        const facts = [item.brand_model, item.serial_number && `S/N ${item.serial_number}`, item.asset_tag && `Tag ${item.asset_tag}`]
          .filter(Boolean).map(escapeHTML).join(' / ');
        const condition = item.inventory_condition?.split(':')[0];
        const needsAttention = item.status && !['In Use', 'Available'].includes(item.status);
        return `<article class="equipment-row"><div class="equipment-image">${item.image_filename ? `<img src="/media/${escapeHTML(item.image_filename)}" alt="${escapeHTML(item.name)}" loading="lazy">` : '<span>AV</span>'}</div><span class="item-id">${escapeHTML(item.id)}<small class="asset-tag-label">${escapeHTML(item.asset_tag || '')}</small></span><div class="equipment-description"><strong>${escapeHTML(item.name)}</strong><span>${facts}</span></div><span class="category">${escapeHTML(item.category)}</span><div class="last-used"><span>Last used: ${escapeHTML(item.last_event_name || 'Never')}</span>${item.status ? `<span class="status-chip ${needsAttention ? 'warn' : 'good'}">${escapeHTML(item.status)}</span>` : ''}${condition ? `<span class="inventory-condition" title="${escapeHTML(item.inventory_condition)}">${escapeHTML(condition)}</span>` : ''}</div><div class="row-actions"><button class="button button-small" data-history="${escapeHTML(item.id)}" type="button">History</button><button class="button button-small" data-edit-equipment="${escapeHTML(item.id)}" type="button">Edit</button><button class="button button-small button-danger" data-delete-equipment="${escapeHTML(item.id)}" type="button">Delete</button></div></article>`;
<<<<<<< HEAD
      }).join('') || '<div class="empty-state">No matching equipment.</div>'}</div></div>
    </div>
    </div>`

=======
      }).join('') || `<div class="empty-state"><strong>${state.equipmentSearch ? 'No matching equipment.' : 'No equipment registered yet.'}</strong><p>${state.equipmentSearch ? 'Try another search.' : 'Equipment added to the register will appear here.'}</p></div>`}</div>${state.equipmentHasMore ? '<div class="load-more-wrap"><button class="button" data-load-more-equipment type="button">Load more equipment</button></div>' : ''}</div>
    </div>
    </div>`;
>>>>>>> testing
}

function renderReports() {
  $('#reportsView').innerHTML = `
    <div class="page-head"><div><p class="eyebrow">Downloads / 03</p><h1>Exports</h1></div><a class="button button-dark" href="/api/admin/backup">Download database backup</a></div>
    <div class="reports-grid">
      <article class="report-item"><p class="eyebrow">Inventory</p><h2>Full register</h2><p>Equipment IDs, categories, and archive status.</p><a class="button button-dark" href="/api/equipment/export.csv">Download CSV</a></article>
      <article class="report-item"><p class="eyebrow">Follow-up</p><h2>Needs attention</h2><p>Flagged issues, return conditions, and unresolved repairs.</p><a class="button button-dark" href="/api/reports/attention.csv">Download CSV</a></article>
    </div>
    <section class="repair-list"><p class="eyebrow">Event records</p><h2>Event exports</h2><div class="equipment-list">${state.reportEvents.map((event) => `<article class="event-export-row"><div class="event-export-info"><strong>${escapeHTML(event.name)}</strong><span>${escapeHTML(event.event_date)} / ${event.kit_count} items</span></div><a class="button button-small" href="/api/events/${encodeURIComponent(event.id)}/export.csv">CSV</a></article>`).join('') || '<div class="empty-state">Create an event to enable event exports.</div>'}</div></section>`;
}

function openDialog(content) {
  const dialog = $('#modalDialog');
  dialog.innerHTML = content;
  const heading = dialog.querySelector('h2');
  if (heading) { heading.id ||= 'dialogTitle'; dialog.setAttribute('aria-labelledby', heading.id); }
  dialog.showModal();
  dialog.querySelector('input:not([type=hidden]), select, textarea, button')?.focus();
}

function openCategoryDialog() {
  openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Equipment register</p><h2>Add category</h2></div><button class="icon-button" data-close-modal aria-label="Close">&times;</button></div><form id="categoryForm" class="modal-form"><div class="field"><label for="newCategoryName">Category name</label><input id="newCategoryName" name="name" maxlength="80" placeholder="Audio" required></div><div class="modal-actions"><button class="button" data-close-modal type="button">Cancel</button><button class="button button-primary" type="submit">Save category</button></div></form></div>`);
  $('#newCategoryName').focus();
}

async function openEquipmentHistory(id) {
  try {
    const data = await api(`/api/equipment/${encodeURIComponent(id)}/history`);
    const history = data.history || [
      ...(data.scans || []).map((scan) => ({ date: scan.scanned_at, title: `${scan.phase.toUpperCase()} scan / ${scan.event_name}`, details: `${scan.issue ? `Issue: ${scan.note || 'Flagged'}` : 'No issue flagged'}${scan.condition ? ` / ${scan.condition}` : ''}` })),
      ...(data.repairs || []).map((repair) => ({ date: repair.repaired_at, title: `Repair / ${repair.event_name} / ${repair.repaired_by}`, details: `${repair.work_performed}${repair.needs_attention ? ' / Still needs attention' : ''}` }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));
    openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Equipment history</p><h2>${escapeHTML(data.equipment.name)}</h2><span class="item-id">${escapeHTML(data.equipment.id)} / ${escapeHTML(data.equipment.category)}</span></div><button class="icon-button" data-close-modal aria-label="Close">&times;</button></div><div class="history-list">${history.map((entry) => `<div class="history-entry"><strong>${escapeHTML(entry.title)}</strong><span>${escapeHTML(prettyTime(entry.date))} / ${escapeHTML(entry.details)}</span></div>`).join('') || '<p class="muted">No event history yet.</p>'}</div></div>`);
  } catch (error) { notify(error.message); }
}

function openRepairForm(itemId, sourceScanId, note) {
  const item = state.eventDetail.kit.find((entry) => entry.id === itemId);
  state.repairSource = { itemId, sourceScanId: sourceScanId ? Number(sourceScanId) : null };
  openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Event repair / ${escapeHTML(state.eventDetail.event.name)}</p><h2>Log repair</h2><span class="item-id">${escapeHTML(item.id)} / ${escapeHTML(item.name)}</span></div><button class="icon-button" data-close-modal aria-label="Close">&times;</button></div><form id="repairForm" class="modal-form"><div class="field"><label for="repairBy">Repaired by</label><input id="repairBy" name="repairedBy" maxlength="120" autocomplete="name" required></div><div class="field"><label for="repairIssue">Issue</label><textarea id="repairIssue" name="issue" maxlength="500" required>${escapeHTML(note)}</textarea></div><div class="field"><label for="repairWork">Work performed</label><textarea id="repairWork" name="workPerformed" maxlength="1000" required></textarea></div><label class="toggle-label"><input id="needsAttention" name="needsAttention" type="checkbox"> Still needs attention</label><div class="modal-actions"><button class="button" data-close-modal type="button">Cancel</button><button class="button button-primary" type="submit">Save repair</button></div></form></div>`);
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
<<<<<<< HEAD
    if (state.eventDetail?.event?.completed) { state.showHistory = true; await loadEvents(true); }
    $('#scanId')?.focus();
=======
    if (!state.cameraStream) $('#scanId')?.focus();
>>>>>>> testing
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
  if (!state.cameraStream) return;
  if (state.cameraSubmitting) {
    state.cameraFrame = requestAnimationFrame(scanCameraFrame);
    return;
  }
  const video = $('#cameraVideo');
  if (video.readyState < 2) {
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
    state.cameraClearFrames = 0;
    if (code !== state.cameraBlockedCode) {
      state.cameraBlockedCode = code;
      state.cameraSubmitting = true;
      try { await submitScan(code); }
      finally { state.cameraSubmitting = false; }
    }
  } else {
    state.cameraClearFrames += 1;
    if (state.cameraClearFrames >= 4) state.cameraBlockedCode = null;
  }
  state.cameraFrame = requestAnimationFrame(scanCameraFrame);
}

function stopCamera() {
  cancelAnimationFrame(state.cameraFrame);
  state.cameraStream?.getTracks().forEach((track) => track.stop());
  state.cameraStream = null;
  state.cameraDetector = null;
  state.cameraSubmitting = false;
  state.cameraBlockedCode = null;
  state.cameraClearFrames = 0;
  if ($('#cameraDialog').open) $('#cameraDialog').close();
}

$('#cameraDialog')?.addEventListener('close', stopCamera);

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
<<<<<<< HEAD
        <p class="print-meta">${escapeHTML(prettyDate(event.event_date))} · On-call: ${escapeHTML(event.on_call_names || '—')} (${Number(event.on_call_count || 0)}) · Package: ${escapeHTML(event.client_package || '—')} · Room: ${escapeHTML(event.function_room || '—')}</p>
=======
        <p class="print-meta">${escapeHTML(prettyDate(event.event_date))} / On-call: ${escapeHTML(event.on_call_names || 'N/A')} (${Number(event.on_call_count || 0)}) / Package: ${escapeHTML(event.client_package || 'N/A')} / Room: ${escapeHTML(event.function_room || 'N/A')}</p>
>>>>>>> testing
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

<<<<<<< HEAD
=======
function openEventEditDialog(event) {
  const adminOptions = state.users.filter(user => user.role === 'ADMIN' && user.active)
    .map(user => `<option value="${escapeHTML(user.id)}" ${event.scan_personnel_id === user.id ? 'selected' : ''}>${escapeHTML(user.display_name)}</option>`).join('');
  openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Event registry</p><h2>Edit event</h2></div><button class="icon-button" data-close-modal aria-label="Close">&times;</button></div>
    <form id="eventEditForm" class="modal-form">
      <div class="field"><label>Event Name</label><input name="name" value="${escapeHTML(event.name)}" required></div>
      <div class="field"><label>Client Organizer (optional)</label><input name="organizer" value="${escapeHTML(event.organizer || '')}"></div>
      <div class="field"><label>Date</label><input name="date" type="date" value="${escapeHTML(event.event_date)}" required></div>
      <div class="field"><label>Function Room</label><input name="functionRoom" value="${escapeHTML(event.function_room || '')}" required></div>
      <div class="field"><label>Package Type</label><input name="clientPackage" value="${escapeHTML(event.client_package || '')}" required></div>
      <div class="field"><label>AV Lead / Technical in Charge</label><input name="avLead" value="${escapeHTML(event.av_lead || '')}" required></div>
      <div class="field"><label>Number of On-call Crew</label><input name="onCallCount" type="number" min="0" value="${Number(event.on_call_count || 0)}" required></div>
      <fieldset class="crew-picker"><legend>Assigned Crew Members</legend><p class="muted">Select every crew member assigned to this event.</p>${renderCrewPicker((event.on_call_crew || []).map(person => person.id))}</fieldset>
      <div class="field"><label>Setup Time</label><input name="setupTime" type="time" value="${escapeHTML(event.setup_time || '')}" required></div>
      <div class="field"><label>Event Start Time</label><input name="eventStartTime" type="time" value="${escapeHTML(event.event_start_time || '')}" required></div>
      <div class="field"><label>Event End Time</label><input name="eventEndTime" type="time" value="${escapeHTML(event.event_end_time || '')}" required></div>
      <div class="field"><label>Equipment Scan Personnel</label><select name="scanPersonnelId"><option value="">Unassigned</option>${adminOptions}</select></div>
      <div class="modal-actions"><button class="button" data-close-modal type="button">Cancel</button><button class="button button-primary" type="submit">Save event</button></div>
    </form></div>`);
}

>>>>>>> testing
document.addEventListener('click', async (event) => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.view) return showView(target.dataset.view);
  if (target.dataset.reviewEvent) {
    state.view = 'events';
    state.currentEventId = target.dataset.reviewEvent;
    state.showHistory = false;
    $$('.view').forEach(section => { section.hidden = section.id !== 'eventsView'; });
    syncNavigation();
    writeRoute();
    return loadEventDetail(target.dataset.reviewEvent);
  }
  if (target.dataset.eventMode) { state.showHistory = target.dataset.eventMode === 'history'; writeRoute(); return loadEvents(state.showHistory); }
  if (target.hasAttribute('data-load-more-events')) return loadMoreEvents();
  if (target.hasAttribute('data-load-more-equipment')) return loadMoreEquipment();
  if (target.dataset.deleteCrew) {
    try { await api(`/api/admin/crew/${encodeURIComponent(target.dataset.deleteCrew)}`, { method: 'DELETE' }); await loadCrew(); } catch (error) { notify(error.message); }
    return;
  }
  if (target.dataset.deleteAvailabilityRule || target.dataset.deleteAvailabilityOverride) {
    const kind = target.dataset.deleteAvailabilityRule ? 'rules' : 'overrides';
    const id = target.dataset.deleteAvailabilityRule || target.dataset.deleteAvailabilityOverride;
    try { await api(`/api/availability/me/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' }); await loadAvailability(); notify('Availability entry removed.'); }
    catch (error) { notify(error.message); }
    return;
  }
  if (target.dataset.deleteUser) {
    const user = state.users.find(entry => entry.id === target.dataset.deleteUser);
    if (!user || !confirm(`Delete access for ${user.display_name} (@${user.username})? Events assigned to this account will become unassigned.`)) return;
    try { await api(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE' }); await loadUsers(); notify('Account access deleted.'); }
    catch (error) { notify(error.message); }
    return;
  }
  if (target.hasAttribute('data-retry-events')) { await loadEvents(state.showHistory); return; }
  if (target.dataset.retryEvent) return loadEventDetail(target.dataset.retryEvent);
  if (target.id === 'notificationsButton') { await loadNotifications(); openNotifications(); return; }
  if (target.dataset.markNotification) {
    try { await api(`/api/notifications/${encodeURIComponent(target.dataset.markNotification)}/read`, { method: 'POST' }); await loadNotifications(); openNotifications(); }
    catch (error) { notify(error.message); }
    return;
  }
  if (target.hasAttribute('data-clear-event-filters')) { state.eventFilters = {}; await loadEvents(state.showHistory); return; }
  if (target.hasAttribute('data-theme-toggle')) {
    const theme = state.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('marquis-theme', theme); } catch { /* Continue without persisted preference. */ }
    return applyTheme(theme);
  }
  if (target.hasAttribute('data-add-category')) return openCategoryDialog();
  if (target.id === 'equipmentSortDirection') {
    state.equipmentSortDirection = state.equipmentSortDirection === 'asc' ? 'desc' : 'asc';
    return loadAllEquipmentForSort();
  }
  if (target.hasAttribute('data-open-event')) { if ($('#modalDialog').open) $('#modalDialog').close(); state.currentEventId = target.dataset.openEvent; writeRoute(); return loadEventDetail(target.dataset.openEvent); }
  if (target.hasAttribute('data-back-events')) { state.currentEventId = null; state.eventDetail = null; state.showHistory = target.dataset.history === 'true'; writeRoute(); return renderEvents(); }
  if (target.dataset.phase) { state.phase = target.dataset.phase; return renderEventDetail(); }
  if (target.hasAttribute('data-repair')) return openRepairForm(target.dataset.repair, target.dataset.scanId, target.dataset.note);
  if (target.hasAttribute('data-history')) return openEquipmentHistory(target.dataset.history);
  if (target.hasAttribute('data-edit-equipment')) {
    const item = state.equipment.find((entry) => entry.id === target.dataset.editEquipment);
    return openDialog(`
      <div class="modal-content">
        <div class="modal-head"><div><p class="eyebrow">Asset register</p><h2>Edit equipment</h2><span class="item-id">${escapeHTML(item.id)}</span></div><button class="icon-button" data-close-modal aria-label="Close">&times;</button></div>
        <form id="editEquipmentForm" class="modal-form" enctype="multipart/form-data">
          <input type="hidden" name="id" value="${escapeHTML(item.id)}">
          <div class="field"><label for="editName">Name</label><input id="editName" name="name" value="${escapeHTML(item.name)}" required></div>
          <div class="field"><label for="editCategory">Category</label><input id="editCategory" name="category" value="${escapeHTML(item.category)}" required></div>
          <div class="field"><label for="editSerial">Serial number</label><input id="editSerial" name="serialNumber" maxlength="120" value="${escapeHTML(item.serial_number || '')}"></div>
          <div class="field"><label for="editAssetTag">Asset tag</label><input id="editAssetTag" name="assetTag" maxlength="120" value="${escapeHTML(item.asset_tag || '')}"></div>
          ${item.image_filename ? `<img class="edit-equipment-image" src="/media/${escapeHTML(item.image_filename)}" alt="Current ${escapeHTML(item.name)} image">` : ''}
          <div class="field"><label for="editImage">${item.image_filename ? 'Replace image' : 'Equipment image'}</label><div class="file-upload"><label class="file-upload-button" for="editImage">${item.image_filename ? 'Replace image' : 'Choose image'}</label><span id="editImageFileName" class="file-upload-name" aria-live="polite">No new image selected</span><input id="editImage" class="file-upload-input" name="image" type="file" accept="image/png,image/jpeg,image/webp"></div><span class="muted">PNG, JPEG or WebP / max 5 MB</span></div>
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
    openEventEditDialog(event);
    return;
    openDialog(`<div class="modal-content"><div class="modal-head"><div><p class="eyebrow">Edit event</p><h2>${escapeHTML(event.name)}</h2></div><button class="icon-button" data-close-modal aria-label="Close">&times;</button></div><form id="eventEditForm" class="modal-form"><div class="field"><label for="editEventName">Event name</label><input id="editEventName" name="name" value="${escapeHTML(event.name)}" required></div><div class="field"><label for="editEventDate">Event date</label><input id="editEventDate" name="date" type="date" value="${escapeHTML(event.event_date)}" required></div><div class="field"><label for="editOnCallNames">On-call person names</label><input id="editOnCallNames" name="onCallNames" value="${escapeHTML(event.on_call_names || '')}"></div><div class="field"><label for="editOnCallCount">On-call persons (count)</label><input id="editOnCallCount" name="onCallCount" type="number" min="0" value="${Number(event.on_call_count || 0)}"></div><div class="field"><label for="editClientPackage">Client package</label><input id="editClientPackage" name="clientPackage" value="${escapeHTML(event.client_package || '')}"></div><div class="field"><label for="editFunctionRoom">Function room used</label><input id="editFunctionRoom" name="functionRoom" value="${escapeHTML(event.function_room || '')}"></div><div class="modal-actions"><button class="button" data-close-modal type="button">Cancel</button><button class="button button-primary" type="submit">Save</button></div></form></div>`);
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
    state.user = null;
    $('#appShell').hidden = true;
    $('#loginView').hidden = false;
  }
});

document.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const formId = form.getAttribute('id');
  const formData = new FormData(form);
  const data = Object.fromEntries(formData);
  if (formId === 'eventCreateForm' || formId === 'eventEditForm') data.onCallCrewIds = formData.getAll('onCallCrewIds');
  if (formId === 'eventEditForm') data.availabilityOverrides = (state.eventDetail?.event?.on_call_crew || []).filter(person => person.availability_override).map(person => ({ crewId: person.id, reason: person.override_reason || '' }));
  try {
    if (formId === 'loginForm') {
      const button = $('#loginButton');
      button.disabled = true;
      button.textContent = 'Signing in...';
      $('#loginError').textContent = '';
      $('#loginStatus').textContent = 'Checking your account...';
      const session = await api('/api/login', { method: 'POST', body: { username: data.username, password: data.password } });
      state.user = session.user;
      applyRoleNavigation();
      $('#loginStatus').textContent = 'Loading your dashboard...';
      if (state.user.role === 'SUPER_ADMIN') await loadUsers();
      if (state.user.role === 'SUPER_ADMIN') await loadCrew();
      await loadNotifications();
      $('#loginView').hidden = true;
      $('#appShell').hidden = false;
      restoreRouteFromLocation();
      $('#loginStatus').textContent = '';
    } else if (formId === 'userCreateForm') {
      await api('/api/admin/users', { method: 'POST', body: data }); form.reset(); await loadUsers(); notify('Account created.');
    } else if (formId === 'crewCreateForm') {
      await api('/api/admin/crew', { method: 'POST', body: new FormData(form) }); form.reset(); await loadCrew(); notify('Crew member added.');
    } else if (formId === 'availabilityRuleForm') {
      await api('/api/availability/me/rules', { method: 'POST', body: data }); await loadAvailability(); notify('Weekly availability saved.');
    } else if (formId === 'availabilityOverrideForm') {
      await api('/api/availability/me/overrides', { method: 'POST', body: data }); await loadAvailability(); notify('Date exception saved.');
    } else if (formId === 'crewAssignmentForm') {
      const assignments = formData.getAll('crewId').map(crewId => {
        const reason = form.querySelector(`[data-override-reason="${CSS.escape(crewId)}"]`)?.value.trim() || '';
        const status = form.querySelector(`[data-assignment-choice][value="${CSS.escape(crewId)}"]`)?.dataset.availabilityStatus;
        if (status !== 'AVAILABLE' && reason.length < 3) throw new Error('Add a reason for each unavailable crew member selected.');
        return { crewId, overrideAvailability: status !== 'AVAILABLE', overrideReason: reason };
      });
      await api(`/api/events/${encodeURIComponent(form.dataset.eventId)}/crew-assignments`, { method: 'PUT', body: { assignments } });
      await loadAvailability(); notify('Crew assignments saved.');
    } else if (form.classList.contains('crew-edit-form')) {
      const crewData = new FormData(form);
      crewData.set('active', formData.has('active') ? '1' : '0');
      await api(`/api/admin/crew/${encodeURIComponent(form.dataset.crewId)}`, { method: 'PUT', body: crewData });
      await loadCrew(); notify('Crew profile updated.');
    } else if (form.classList.contains('discrepancy-review-form')) {
      const { eventId, equipmentId } = form.dataset;
      await api(`/api/review/discrepancies/${encodeURIComponent(eventId)}/${encodeURIComponent(equipmentId)}`, { method: 'PUT', body: data });
      if (state.currentEventId === eventId) await loadEventDetail(eventId);
      await loadDiscrepancies();
      notify(`${equipmentId} discrepancy resolved and recorded.`);
    } else if (formId === 'eventFilterForm') {
      state.eventFilters = Object.fromEntries([...formData].filter(([, value]) => value));
      await loadEvents(state.showHistory);
    } else if (formId === 'eventStatusForm') {
      await api(`/api/events/${encodeURIComponent(state.currentEventId)}/status`, { method: 'PUT', body: data });
      await loadEventDetail(state.currentEventId); await loadEvents(state.showHistory); notify('Event status updated.');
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
    if (formId === 'loginForm') {
      state.user = null;
      $('#loginError').textContent = error.message || 'Sign in could not be completed. Please try again.';
      $('#loginStatus').textContent = '';
    }
    else notify(error.message);
  } finally {
    if (formId === 'loginForm') {
      $('#loginButton').disabled = false;
      $('#loginButton').textContent = 'Sign in';
    }
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'availabilityCrewSearch') {
    state.availabilityCrewSearch = event.target.value;
    filterAvailabilityRoster();
    return;
  }
  if (event.target.id === 'qrGallerySearch') {
    const value = event.target.value;
    const cursor = event.target.selectionStart ?? value.length;
    renderQRGallery(value);
    const search = $('#qrGallerySearch');
    search.focus();
    search.setSelectionRange(cursor, cursor);
    return;
  }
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
  if (event.target.id === 'availabilityCrewFilter') {
    state.availabilityCrewFilter = event.target.value;
    filterAvailabilityRoster();
    return;
  }
  if (event.target.id === 'availabilityEventSelect') {
    state.availabilitySelectedEventId = event.target.value;
    return loadAvailabilityCandidates(event.target.value);
  }
  if (event.target.matches('[data-assignment-choice]')) {
    const row = event.target.closest('.candidate-row');
    const override = row?.querySelector('.candidate-override');
    const reason = override?.querySelector('input');
    const needed = event.target.checked && event.target.dataset.availabilityStatus !== 'AVAILABLE';
    if (override) override.hidden = !needed;
    if (reason) reason.required = needed;
    return;
  }
  if (event.target.matches('.discrepancy-review-form select[name="resolution"]')) {
    const note = $('textarea[name="note"]', event.target.form);
    if (note) note.required = event.target.value === 'OTHER';
    return;
  }
  if (event.target.matches('[data-user-role], [data-user-active]')) {
    const id = event.target.dataset.userRole || event.target.dataset.userActive;
    const role = $(`[data-user-role="${CSS.escape(id)}"]`)?.value;
    const active = $(`[data-user-active="${CSS.escape(id)}"]`)?.checked;
    api(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'PUT', body: { ...(role ? { role } : {}), ...(typeof active === 'boolean' ? { active } : {}) } })
      .then(() => loadUsers()).catch(error => { notify(error.message); loadUsers(); });
    return;
  }
  if (event.target.matches('input[type="file"][name="image"]')) {
    const fileNameId = event.target.id === 'equipmentImage' ? 'equipmentImageFileName' : 'editImageFileName';
    const fileName = event.target.files?.[0]?.name || (event.target.id === 'equipmentImage' ? 'No image selected' : 'No new image selected');
    $(`#${fileNameId}`).textContent = fileName;
  }
  if (event.target.id === 'equipmentSort') {
    state.equipmentSort = event.target.value;
    return loadAllEquipmentForSort();
  }
  if (event.target.id === 'kitMode') {
    $$('[data-mode-field]').forEach((field) => { field.hidden = field.dataset.modeField !== event.target.value; });
  }
});

window.addEventListener('popstate', restoreRouteFromLocation);
window.addEventListener('hashchange', restoreRouteFromLocation);
window.addEventListener('beforeprint', () => { $('#appShell').hidden = true; });
window.addEventListener('afterprint', () => { $('#appShell').hidden = false; });

async function boot() {
  applyTheme(state.theme);
  try {
    const session = await api('/api/session');
    state.user = session.user;
    $('#loginView').hidden = session.authenticated;
    $('#appShell').hidden = !session.authenticated;
    if (session.authenticated) {
      applyRoleNavigation();
      if (session.user.role === 'SUPER_ADMIN') await loadUsers();
      if (session.user.role === 'SUPER_ADMIN') await loadCrew();
      await loadNotifications();
      restoreRouteFromLocation();
    }
  } catch (error) {
    $('#loginView').hidden = false;
    $('#loginError').textContent = error.message;
  }
}

enhanceButtonIcons();
const buttonIconObserver = new MutationObserver(records => {
  for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) enhanceButtonIcons(node);
});
buttonIconObserver.observe(document.body, { childList: true, subtree: true });
boot();
window.setInterval(() => {
  if (state.user && document.visibilityState === 'visible') loadNotifications({ quiet: true });
}, 30000);
window.addEventListener('focus', () => { if (state.user) loadNotifications({ quiet: true }); });
