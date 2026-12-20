import { randomUUID, timingSafeEqual, scryptSync, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import express from 'express';
import cookieSession from 'cookie-session';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { nextEquipmentId } from './database.js';
import { parseEquipmentWorkbook } from './excel-import.js';

const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url));
const projectDirectory = path.resolve(publicDirectory, '..');
const conditions = new Set(['Good', 'Needs repair', 'Faulty']);
const allowedImageTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp']
]);
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 40, fieldSize: 32 * 1024, parts: 42 }
});
const workbookUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5, parts: 6 }
});

async function saveEquipmentImage(file, uploadDirectory) {
  if (!file) return null;
  const detected = await fileTypeFromBuffer(file.buffer);
  const extension = detected && allowedImageTypes.get(detected.mime);
  if (!extension) {
    const error = new Error('Use a valid PNG, JPEG, or WebP image.');
    error.statusCode = 400;
    throw error;
  }
  await mkdir(uploadDirectory, { recursive: true });
  const filename = `${randomUUID()}.${extension}`;
  await writeFile(path.join(uploadDirectory, filename), file.buffer, { flag: 'wx' });
  return filename;
}

async function removeUnusedImage(db, uploadDirectory, filename) {
  if (!filename) return;
  if (db.prepare('SELECT 1 FROM equipment WHERE image_filename = ? LIMIT 1').get(filename)) return;
  await unlink(path.join(uploadDirectory, filename)).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
}

async function removeUnusedCrewPhoto(db, uploadDirectory, filename) {
  if (!filename || /^https?:\/\//i.test(filename)) return;
  if (db.prepare('SELECT 1 FROM crew WHERE photo_url = ? LIMIT 1').get(filename)) return;
  if (db.prepare('SELECT 1 FROM equipment WHERE image_filename = ? LIMIT 1').get(filename)) return;
  await unlink(path.join(uploadDirectory, filename)).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function cleanText(value, maxLength = 500) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

function csvResponse(res, filename, headers, rows) {
  const body = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(`\uFEFF${body}`);
}

function getEvent(db, id) {
  return db.prepare('SELECT * FROM events WHERE id = ?').get(id);
}

function requireEvent(db, id, res) {
  const event = getEvent(db, id);
  if (!event) res.status(404).json({ error: 'Event not found.' });
  return event;
}

function assignedCrewIds(db, eventId) {
  return db.prepare('SELECT crew_id FROM event_crew WHERE event_id = ? ORDER BY assigned_at, crew_id').all(eventId).map((row) => row.crew_id);
}

function validCrewIds(db, crewIds, eventId = null) {
  if (!crewIds.length) return true;
  if (crewIds.length > 100 || new Set(crewIds).size !== crewIds.length) return false;
  const matches = db.prepare(`SELECT id FROM crew WHERE id IN (${crewIds.map(() => '?').join(',')}) AND (active = 1 OR EXISTS (SELECT 1 FROM event_crew WHERE event_crew.event_id = ? AND event_crew.crew_id = crew.id))`).all(...crewIds, eventId);
  return matches.length === crewIds.length;
}

const eventStatuses = new Set(['DRAFT', 'UPCOMING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']);

function addNotification(db, userId, eventId, type, message) {
  if (!userId) return;
  db.prepare('INSERT INTO notifications (id, user_id, event_id, type, message, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), userId, eventId || null, type, message, new Date().toISOString());
}

function timeInMinutes(value, fallback) {
  const time = value || fallback;
  const match = typeof time === 'string' && time.match(/^(\d{2}):(\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function crewSchedulingConflicts(db, { date, start, end, crewIds, excludeEventId = null }) {
  if (!crewIds.length || start == null || end == null) return [];
  const crewIdSet = new Set(crewIds);
  const candidates = db.prepare(`
    SELECT e.id, e.name, e.setup_time, e.event_start_time, e.event_end_time,
      ec.crew_id, c.name AS crew_name
    FROM events e
    JOIN event_crew ec ON ec.event_id = e.id
    JOIN crew c ON c.id = ec.crew_id
    WHERE e.event_date = ? AND e.status NOT IN ('CANCELLED', 'COMPLETED') AND e.id <> COALESCE(?, '')
  `).all(date, excludeEventId);
  return candidates.filter(row => {
    if (!crewIdSet.has(row.crew_id)) return false;
    const otherStart = timeInMinutes(row.setup_time, row.event_start_time);
    const otherEnd = timeInMinutes(row.event_end_time, row.event_start_time);
    return otherStart != null && otherEnd != null && start < otherEnd && otherStart < end;
  });
}

function weekdayForDate(value) {
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(String(value || ''));
  if (!match) return null;
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : parsed.getUTCDay();
}

function availabilityForCrew(db, crewId, { date, start, end }) {
  const crew = db.prepare('SELECT id, name, role, active, user_id FROM crew WHERE id = ?').get(crewId);
  if (!crew || !crew.active) return { crew_id: crewId, crew_name: crew?.name || '', status: 'INACTIVE', reason: 'Crew member is inactive.' };
  if (!date || start == null || end == null || end <= start) return { crew_id: crewId, crew_name: crew.name, status: 'INCOMPLETE_EVENT', reason: 'Event setup and end times are required.' };
  const weekday = weekdayForDate(date);
  if (weekday == null) return { crew_id: crewId, crew_name: crew.name, status: 'INCOMPLETE_EVENT', reason: 'Event date is invalid.' };
  const rules = db.prepare(`
    SELECT * FROM crew_availability_rules WHERE crew_id = ? AND weekday = ?
      AND (effective_from = '' OR effective_from <= ?)
      AND (effective_until = '' OR effective_until >= ?)
    ORDER BY start_time
  `).all(crewId, weekday, date, date);
  const overrides = db.prepare('SELECT * FROM crew_availability_overrides WHERE crew_id = ? AND event_date = ? ORDER BY start_time').all(crewId, date);
  const blocked = overrides.filter(item => item.status === 'UNAVAILABLE').some(item => {
    if (!item.start_time && !item.end_time) return true;
    const blockStart = timeInMinutes(item.start_time);
    const blockEnd = timeInMinutes(item.end_time);
    return blockStart != null && blockEnd != null && start < blockEnd && blockStart < end;
  });
  if (blocked) return { crew_id: crew.id, crew_name: crew.name, status: 'UNAVAILABLE', reason: 'An unavailable date exception overlaps this event.' };
  const intervals = [
    ...rules.map(rule => [timeInMinutes(rule.start_time), timeInMinutes(rule.end_time)]),
    ...overrides.filter(item => item.status === 'AVAILABLE').map(item => item.start_time && item.end_time
      ? [timeInMinutes(item.start_time), timeInMinutes(item.end_time)] : [0, 1440])
  ].filter(([from, to]) => from != null && to != null && to > from).sort((left, right) => left[0] - right[0]);
  const hasSchedule = rules.length > 0 || overrides.length > 0;
  if (!hasSchedule) return { crew_id: crew.id, crew_name: crew.name, status: 'NOT_SET', reason: 'No availability is recorded for this date.' };
  let coveredUntil = start;
  let partial = false;
  for (const [from, to] of intervals) {
    if (to <= coveredUntil || from > coveredUntil) {
      if (from > start && from < end) partial = true;
      continue;
    }
    coveredUntil = Math.max(coveredUntil, to);
    if (coveredUntil >= end) return { crew_id: crew.id, crew_name: crew.name, status: 'AVAILABLE', reason: '' };
  }
  if (coveredUntil > start || partial || intervals.some(([from, to]) => from < end && to > start)) return { crew_id: crew.id, crew_name: crew.name, status: 'PARTIAL', reason: 'Availability does not cover the full event window.' };
  return { crew_id: crew.id, crew_name: crew.name, status: 'UNAVAILABLE', reason: 'No available time covers the event window.' };
}

function eventSchedule(event) {
  return {
    date: event.event_date,
    start: timeInMinutes(event.setup_time, event.event_start_time),
    end: timeInMinutes(event.event_end_time, event.event_start_time)
  };
}

function validateCrewAssignments(db, { event, crewIds, overrides = [], excludeEventId = null }) {
  const schedule = eventSchedule(event);
  if (crewIds.length && (schedule.start == null || schedule.end == null || schedule.end <= schedule.start)) {
    return { error: 'A valid setup time, event start time, and event end time are required before assigning crew.' };
  }
  const conflicts = crewSchedulingConflicts(db, { date: schedule.date, start: schedule.start, end: schedule.end, crewIds, excludeEventId });
  if (conflicts.length) return { error: 'Crew scheduling conflict.', conflicts: conflicts.map(item => ({ crewId: item.crew_id, crewName: item.crew_name, eventId: item.id, eventName: item.name })) };
  const overrideById = new Map(overrides.map(item => [item.crewId, item.reason]));
  const assignments = [];
  const unavailable = [];
  for (const crewId of crewIds) {
    const availability = availabilityForCrew(db, crewId, schedule);
    const reason = overrideById.get(crewId) || '';
    const overridden = !['AVAILABLE', 'INACTIVE', 'INCOMPLETE_EVENT'].includes(availability.status) && Boolean(reason.trim());
    if (availability.status !== 'AVAILABLE' && !overridden) unavailable.push(availability);
    assignments.push({ crew_id: crewId, availability_override: overridden ? 1 : 0, override_reason: overridden ? reason.trim().slice(0, 500) : '' });
  }
  if (unavailable.length) return { error: 'Some crew members are not available for the full event window.', unavailable };
  return { assignments };
}

function saveEventCrewAssignments(db, { eventId, assignments, assignedBy }) {
  const save = db.transaction(() => {
    db.prepare('DELETE FROM event_crew WHERE event_id = ?').run(eventId);
    const insert = db.prepare(`
      INSERT INTO event_crew (event_id, crew_id, assigned_at, assigned_by_user_id, availability_override, override_reason)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const assignedAt = new Date().toISOString();
    for (const assignment of assignments) insert.run(eventId, assignment.crew_id, assignedAt, assignedBy, assignment.availability_override, assignment.override_reason);
  });
  save();
}

function eventChecklist(db, eventId) {
  return db.prepare(`
    SELECT equipment.id, equipment.name, equipment.category,
      pre.id AS pre_scan_id, pre.scanned_at AS pre_scanned_at,
      pre.issue AS pre_issue, pre.note AS pre_note,
      COALESCE(NULLIF(pre.scanned_by_name, ''), (SELECT display_name FROM users WHERE id = pre.scanned_by_user_id)) AS pre_scanned_by,
      post.id AS post_scan_id, post.scanned_at AS post_scanned_at,
      post.issue AS post_issue, post.note AS post_note,
      COALESCE(NULLIF(post.scanned_by_name, ''), (SELECT display_name FROM users WHERE id = post.scanned_by_user_id)) AS post_scanned_by,
      post.condition AS post_condition
    FROM event_items
    JOIN equipment ON equipment.id = event_items.equipment_id
    LEFT JOIN scans pre ON pre.id = (
      SELECT id FROM scans
      WHERE event_id = event_items.event_id AND equipment_id = event_items.equipment_id AND phase = 'pre'
      ORDER BY id DESC LIMIT 1
    )
    LEFT JOIN scans post ON post.id = (
      SELECT id FROM scans
      WHERE event_id = event_items.event_id AND equipment_id = event_items.equipment_id AND phase = 'post'
      ORDER BY id DESC LIMIT 1
    )
    WHERE event_items.event_id = ?
    ORDER BY equipment.category, equipment.name, equipment.id
  `).all(eventId);
}

function eventRepairs(db, eventId) {
  return db.prepare(`
    SELECT repairs.*, equipment.name AS equipment_name, equipment.category AS equipment_category
    FROM repairs
    JOIN equipment ON equipment.id = repairs.equipment_id
    WHERE repairs.event_id = ?
    ORDER BY repairs.repaired_at DESC, repairs.created_at DESC
  `).all(eventId).map((repair) => ({
    ...repair,
    needs_attention: Boolean(repair.needs_attention)
  }));
}

function ensureCompletedEventDiscrepancies(db, eventId = null) {
  const params = eventId ? [new Date().toISOString(), eventId] : [new Date().toISOString()];
  const eventFilter = eventId ? 'AND e.id = ?' : '';
  db.prepare(`
    INSERT OR IGNORE INTO inventory_discrepancies (event_id, equipment_id, detected_at, updated_at)
    SELECT scans.event_id, scans.equipment_id, MAX(scans.scanned_at), ?
    FROM scans
    JOIN events e ON e.id = scans.event_id
    WHERE e.status = 'COMPLETED' ${eventFilter}
      AND scans.phase = 'pre'
      AND NOT EXISTS (
        SELECT 1 FROM scans returned
        WHERE returned.event_id = scans.event_id AND returned.equipment_id = scans.equipment_id AND returned.phase = 'post'
      )
    GROUP BY scans.event_id, scans.equipment_id
  `).run(...params);
}

function eventDiscrepancies(db, eventId) {
  return db.prepare(`
    SELECT d.event_id, d.equipment_id, equipment.name AS equipment_name, equipment.category,
      d.detected_at, d.resolution, d.resolution_note, d.resolved_by_name, d.resolved_at,
      (SELECT MAX(scanned_at) FROM scans WHERE event_id = d.event_id AND equipment_id = d.equipment_id AND phase = 'post') AS returned_at
    FROM inventory_discrepancies d
    JOIN equipment ON equipment.id = d.equipment_id
    WHERE d.event_id = ?
    ORDER BY equipment.category COLLATE NOCASE, equipment.name COLLATE NOCASE, equipment.id
  `).all(eventId);
}

function reconcileEventScans(db, eventId, phase) {
  const kit = db.prepare('SELECT equipment_id FROM event_items WHERE event_id = ?').all(eventId);
  const kitIds = kit.map((row) => row.equipment_id);
  if (!kitIds.length) return [];

  if (phase === 'pre') {
    const scanned = db.prepare(`
      SELECT DISTINCT equipment_id FROM scans WHERE event_id = ? AND phase = 'pre'
    `).all(eventId);
    const scannedIds = new Set(scanned.map((row) => row.equipment_id));
    return kitIds.filter((id) => !scannedIds.has(id));
  }

  const preScanned = db.prepare(`
    SELECT DISTINCT equipment_id FROM scans WHERE event_id = ? AND phase = 'pre'
  `).all(eventId);
  const postScanned = db.prepare(`
    SELECT DISTINCT equipment_id FROM scans WHERE event_id = ? AND phase = 'post'
  `).all(eventId);
  const preIds = new Set(preScanned.map((row) => row.equipment_id));
  const postIds = new Set(postScanned.map((row) => row.equipment_id));
  return kitIds.filter((id) => preIds.has(id) && !postIds.has(id));
}

export function createApp({
  db,
  password,
  sessionSecret,
  uploadDirectory = path.resolve(projectDirectory, 'data/uploads'),
  production = process.env.NODE_ENV === 'production'
}) {
  if (!db) throw new Error('A database instance is required.');
  if (!password || !sessionSecret) throw new Error('APP_PASSWORD and SESSION_SECRET are required.');

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', production ? 1 : false);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:");
    if (production) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.use('/media', (_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });
  app.use(express.json({ limit: '32kb' }));
  app.use(cookieSession({
    name: 'av.session',
    keys: [sessionSecret],
    httpOnly: true,
    secure: production,
    sameSite: 'lax',
    maxAge: 12 * 60 * 60 * 1000
  }));

  const hashPassword = (value, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(String(value), salt, 64).toString('hex')}`;
  const verifyPassword = (value, stored) => {
    const [salt, hash] = String(stored || '').split(':');
    if (!salt || !hash) return false;
    const actual = scryptSync(String(value), salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  };
  const dummyPasswordHash = hashPassword(randomBytes(32).toString('hex'));
  const loginAttempts = new Map();
  const loginAttemptWindowMs = 10 * 60 * 1000;
  const loginAttemptLimit = 10;
  if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
    const username = cleanText(process.env.SUPER_ADMIN_USERNAME || 'admin', 80).toLowerCase();
    db.prepare('INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), username, 'Super Admin', hashPassword(password), 'SUPER_ADMIN', new Date().toISOString());
  }

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.get('sec-fetch-site') === 'cross-site') return res.status(403).json({ error: 'Cross-site request blocked.' });
    const origin = req.get('origin');
    if (origin) {
      try {
        const expected = new URL(`${req.protocol}://${req.get('host')}`).origin;
        if (new URL(origin).origin !== expected) return res.status(403).json({ error: 'Cross-site request blocked.' });
      } catch { return res.status(403).json({ error: 'Invalid request origin.' }); }
    }
    next();
  });
  app.get('/api/session', (req, res) => {
    const current = req.session?.userId ? db.prepare('SELECT id, username, display_name, role FROM users WHERE id = ? AND active = 1').get(req.session.userId) : null;
    const user = current ? { id: current.id, username: current.username, displayName: current.display_name, role: current.role } : null;
    if (!current) req.session = null;
    else req.session.user = user;
    res.json({ authenticated: Boolean(user), user });
  });
  app.post('/api/login', (req, res) => {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (loginAttempts.size > 10000) {
      for (const [key, attempt] of loginAttempts) if (attempt.resetAt <= now) loginAttempts.delete(key);
      while (loginAttempts.size > 10000) loginAttempts.delete(loginAttempts.keys().next().value);
    }
    let attempt = loginAttempts.get(ip);
    if (!attempt || attempt.resetAt <= now) {
      attempt = { count: 0, resetAt: now + loginAttemptWindowMs };
      loginAttempts.set(ip, attempt);
    }
    if (attempt.count >= loginAttemptLimit) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((attempt.resetAt - now) / 1000))));
      return res.status(429).json({ error: 'Too many sign-in attempts. Try again later.' });
    }
    attempt.count++;
    const username = cleanText(req.body?.username || (req.body?.password ? 'admin' : ''), 80);
    const submittedPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    if (submittedPassword.length > 1024) return res.status(400).json({ error: 'Password is too long.' });
    const user = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username);
    const passwordMatches = verifyPassword(submittedPassword, user?.password_hash || dummyPasswordHash);
    if (!user || !passwordMatches) return res.status(401).json({ error: 'Incorrect username or password.' });
    loginAttempts.delete(ip);
    req.session = { userId: user.id, user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role } };
    return res.json({ authenticated: true, user: req.session.user });
  });
  app.post('/api/logout', (req, res) => {
    req.session = null;
    res.clearCookie('av.session');
    res.json({ authenticated: false, user: null });
  });

  const requireAuthenticated = (req, res, next) => {
    if (!req.session?.userId) return res.status(401).json({ error: 'Please sign in.' });
    const current = db.prepare('SELECT id, username, display_name, role FROM users WHERE id = ? AND active = 1').get(req.session.userId);
    if (!current) { req.session = null; return res.status(401).json({ error: 'Please sign in again.' }); }
    req.session.user = { id: current.id, username: current.username, displayName: current.display_name, role: current.role };
    next();
  };
  app.use('/api', requireAuthenticated);

  const requireRole = (...roles) => (req, res, next) => roles.includes(req.session?.user?.role) ? next() : res.status(403).json({ error: 'You do not have permission to perform this action.' });
  const requireAssignedEvent = (req, res, next) => {
    const event = getEvent(db, req.params.id);
    if (!event) return res.status(404).json({ error: 'Event not found.' });
    if (req.session.user.role === 'SUPER_ADMIN') return next();
    if (req.session.user.role !== 'ADMIN' || event.scan_personnel_id !== req.session.userId) return res.status(403).json({ error: 'This event is not assigned to you for equipment scans.' });
    const scanKey = req.headers['idempotency-key'] || req.body?.idempotencyKey;
    const scanEquipmentId = cleanText(req.body?.equipmentId, 32).toUpperCase();
    const retry = req.method === 'POST' && scanKey && Boolean(db.prepare('SELECT 1 FROM scans WHERE idempotency_key = ? AND event_id = ? AND equipment_id = ? AND phase = ?').get(scanKey, event.id, scanEquipmentId, req.body?.phase));
    const lateReturn = req.method === 'POST' && req.body?.phase === 'post' && (retry || Boolean(db.prepare("SELECT 1 FROM scans pre WHERE pre.event_id = ? AND pre.equipment_id = ? AND pre.phase = 'pre' AND NOT EXISTS (SELECT 1 FROM scans post WHERE post.event_id = pre.event_id AND post.equipment_id = pre.equipment_id AND post.phase = 'post')").get(event.id, scanEquipmentId)));
    if (event.status === 'CANCELLED' || ((event.completed || event.status === 'COMPLETED') && !lateReturn)) return res.status(409).json({ error: 'Completed or cancelled events are read-only, except for recording a return that needs review.' });
    next();
  };

  app.get('/api/dashboard/summary', (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const upcomingEvents = db.prepare("SELECT COUNT(*) AS count FROM events WHERE event_date >= ? AND status IN ('UPCOMING', 'DRAFT')").get(today).count;
    const inProgressEvents = db.prepare("SELECT COUNT(*) AS count FROM events WHERE status = 'IN_PROGRESS'").get().count;
    const incompleteChecklists = db.prepare(`
      SELECT COUNT(*) AS count FROM events e
      WHERE e.status NOT IN ('COMPLETED', 'CANCELLED') AND EXISTS (SELECT 1 FROM event_items i WHERE i.event_id = e.id)
        AND (SELECT COUNT(DISTINCT equipment_id) FROM scans s WHERE s.event_id = e.id AND s.phase = 'post') < (SELECT COUNT(*) FROM event_items i WHERE i.event_id = e.id)
    `).get().count;
    const equipmentIssues = db.prepare("SELECT COUNT(*) AS count FROM equipment WHERE archived = 0 AND (status NOT IN ('', 'In Use', 'Available') OR inventory_condition LIKE 'Needs repair%' OR inventory_condition LIKE 'Faulty%')").get().count;
    const unassignedEvents = db.prepare("SELECT COUNT(*) AS count FROM events e WHERE e.status IN ('DRAFT','UPCOMING','IN_PROGRESS') AND (e.scan_personnel_id IS NULL OR NOT EXISTS (SELECT 1 FROM event_crew ec WHERE ec.event_id = e.id))").get().count;
    res.json({ upcomingEvents, inProgressEvents, incompleteChecklists, equipmentIssues, unassignedEvents });
  });

  app.get('/api/notifications', (req, res) => {
    const notifications = db.prepare('SELECT id, event_id, type, message, created_at FROM notifications WHERE user_id = ? AND read_at IS NULL ORDER BY created_at DESC LIMIT 50').all(req.session.userId);
    const unreadCount = db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND read_at IS NULL').get(req.session.userId).count;
    res.json({ notifications, unreadCount });
  });
  app.post('/api/notifications/:id/read', (req, res) => {
    const result = db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL')
      .run(new Date().toISOString(), req.params.id, req.session.userId);
    res.json({ read: result.changes > 0 });
  });

  app.get('/api/admin/backup', requireRole('SUPER_ADMIN'), async (_req, res, next) => {
    let directory;
    try {
      directory = await mkdtemp(path.join(os.tmpdir(), 'av-event-backup-'));
      const filename = path.join(directory, 'av-event-inventory.sqlite');
      await db.backup(filename);
      res.download(filename, `av-event-inventory-${new Date().toISOString().slice(0, 10)}.sqlite`, async error => {
        await rm(directory, { recursive: true, force: true }).catch(() => {});
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
      next(error);
    }
  });

  app.get('/api/admin/users', requireRole('SUPER_ADMIN'), (_req, res) => res.json(db.prepare('SELECT id, username, display_name, role, active, created_at FROM users ORDER BY display_name COLLATE NOCASE').all()));
  app.post('/api/admin/users', requireRole('SUPER_ADMIN'), (req, res) => {
    const username = cleanText(req.body?.username, 80).toLowerCase();
    const displayName = cleanText(req.body?.displayName, 120);
    const userPassword = String(req.body?.password || '');
    const role = cleanText(req.body?.role, 20).toUpperCase();
    if (!/^[a-z0-9._-]{3,80}$/.test(username) || !displayName || userPassword.length < 12 || !['USER', 'ADMIN', 'SUPER_ADMIN'].includes(role)) return res.status(400).json({ error: 'Use a valid username, display name, role, and password of at least 12 characters.' });
    const id = randomUUID();
    try { db.prepare('INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, username, displayName, hashPassword(userPassword), role, new Date().toISOString()); }
    catch (error) { if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'That username already exists.' }); throw error; }
    res.status(201).json({ id, username, display_name: displayName, role, active: 1 });
  });
  app.put('/api/admin/users/:id', requireRole('SUPER_ADMIN'), (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const role = req.body?.role === undefined ? user.role : cleanText(req.body?.role, 20).toUpperCase();
    const activeValue = req.body?.active;
    if (activeValue !== undefined && ![true, false, 1, 0].includes(activeValue)) return res.status(400).json({ error: 'Active must be true or false.' });
    const active = activeValue === undefined ? user.active : Number(Boolean(activeValue));
    if (!['USER', 'ADMIN', 'SUPER_ADMIN'].includes(role)) return res.status(400).json({ error: 'Select a valid role.' });
    if (user.id === req.session.userId && (!active || role !== 'SUPER_ADMIN')) return res.status(400).json({ error: 'You cannot deactivate or demote your own account.' });
    if (user.role === 'SUPER_ADMIN' && (role !== 'SUPER_ADMIN' || !active)) {
      const activeSuperAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'SUPER_ADMIN' AND active = 1").get().count;
      if (activeSuperAdmins <= 1) return res.status(409).json({ error: 'At least one active Super Admin account must remain.' });
    }
    if (req.body?.password !== undefined && req.body.password !== '' && String(req.body.password).length < 12) return res.status(400).json({ error: 'Password must be at least 12 characters.' });
    const passwordHash = req.body?.password ? hashPassword(req.body.password) : null;
    const updateUser = db.transaction(() => {
      db.prepare('UPDATE users SET role = ?, active = ?, password_hash = COALESCE(?, password_hash) WHERE id = ?').run(role, active, passwordHash, user.id);
      if (role !== 'ADMIN' || !active) db.prepare('UPDATE crew SET user_id = NULL WHERE user_id = ?').run(user.id);
    });
    updateUser();
    res.json({ ok: true });
  });
  app.delete('/api/admin/users/:id', requireRole('SUPER_ADMIN'), (req, res) => {
    const user = db.prepare('SELECT id, role, active FROM users WHERE id = ?').get(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    if (user.id === req.session.userId) return res.status(400).json({ error: 'You cannot delete your own account.' });
    if (user.role === 'SUPER_ADMIN' && user.active && db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'SUPER_ADMIN' AND active = 1").get().count <= 1) return res.status(409).json({ error: 'At least one active Super Admin account must remain.' });
    const removeUser = db.transaction(() => {
      db.prepare('UPDATE events SET scan_personnel_id = NULL WHERE scan_personnel_id = ?').run(user.id);
      return db.prepare('DELETE FROM users WHERE id = ?').run(user.id).changes;
    });
    res.json({ deleted: removeUser() === 1 });
  });

  app.get('/api/admin/crew', requireRole('SUPER_ADMIN'), (_req, res) => res.json(db.prepare('SELECT * FROM crew ORDER BY active DESC, name COLLATE NOCASE').all()));
  app.post('/api/admin/crew', requireRole('SUPER_ADMIN'), imageUpload.single('photo'), async (req, res, next) => {
    const name = cleanText(req.body?.name, 120);
    if (!name) return res.status(400).json({ error: 'Crew name is required.' });
    const userId = cleanText(req.body?.userId, 80) || null;
    if (userId && !db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'ADMIN' AND active = 1").get(userId)) return res.status(400).json({ error: 'Linked account must be an active Admin.' });
    if (userId && db.prepare('SELECT 1 FROM crew WHERE user_id = ?').get(userId)) return res.status(409).json({ error: 'This Admin account is already linked to a crew profile.' });
    let photoFilename;
    try {
      photoFilename = await saveEquipmentImage(req.file, uploadDirectory);
      const crewMember = { id: randomUUID(), user_id: userId, name, role: cleanText(req.body?.role, 80), phone: cleanText(req.body?.phone, 40), photo_url: photoFilename || '', created_at: new Date().toISOString(), active: 1 };
      db.prepare('INSERT INTO crew (id, user_id, name, role, phone, photo_url, created_at, active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)').run(crewMember.id, crewMember.user_id, crewMember.name, crewMember.role, crewMember.phone, crewMember.photo_url, crewMember.created_at);
      res.status(201).json(crewMember);
    } catch (error) {
      if (photoFilename) await removeUnusedCrewPhoto(db, uploadDirectory, photoFilename).catch(() => {});
      next(error);
    }
  });
  app.put('/api/admin/crew/:id', requireRole('SUPER_ADMIN'), imageUpload.single('photo'), async (req, res, next) => {
    const existing = db.prepare('SELECT * FROM crew WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Crew member not found.' });
    const name = req.body?.name === undefined ? existing.name : cleanText(req.body.name, 120);
    const role = req.body?.role === undefined ? existing.role : cleanText(req.body.role, 80);
    const phone = req.body?.phone === undefined ? existing.phone : cleanText(req.body.phone, 40);
    const active = req.body?.active === undefined ? existing.active : ([false, 0, '0', 'false'].includes(req.body.active) ? 0 : 1);
    const userId = req.body?.userId === undefined ? existing.user_id : (cleanText(req.body.userId, 80) || null);
    if (!name) return res.status(400).json({ error: 'Crew member name is required.' });
    if (userId && !db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'ADMIN' AND active = 1").get(userId)) return res.status(400).json({ error: 'Linked account must be an active Admin.' });
    if (userId && db.prepare('SELECT 1 FROM crew WHERE user_id = ? AND id <> ?').get(userId, existing.id)) return res.status(409).json({ error: 'This Admin account is already linked to a crew profile.' });
    let photoFilename;
    try {
      photoFilename = await saveEquipmentImage(req.file, uploadDirectory);
      const storedPhoto = photoFilename || (req.body?.removePhoto === 'true' ? '' : existing.photo_url);
      db.prepare('UPDATE crew SET user_id = ?, name = ?, role = ?, phone = ?, photo_url = ?, active = ? WHERE id = ?').run(userId, name, role, phone, storedPhoto, active, existing.id);
      if (storedPhoto !== existing.photo_url) await removeUnusedCrewPhoto(db, uploadDirectory, existing.photo_url);
      res.json({ ...existing, user_id: userId, name, role, phone, photo_url: storedPhoto, active });
    } catch (error) {
      if (photoFilename) await removeUnusedCrewPhoto(db, uploadDirectory, photoFilename).catch(() => {});
      next(error);
    }
  });
  app.delete('/api/admin/crew/:id', requireRole('SUPER_ADMIN'), (req, res) => {
    res.json({ deactivated: db.prepare('UPDATE crew SET active = 0 WHERE id = ?').run(req.params.id).changes > 0 });
  });

  // Default-deny policy for routes that do not have their own narrower requireRole check.
  // SUPER_ADMIN remains subject to those route-level checks (e.g. scoped resource ownership).
  app.use('/api', (req, res, next) => {
    const role = req.session.user.role;
    if (role === 'SUPER_ADMIN') return next();
    const path = req.path;
    const method = req.method;
    const is = (verb, pattern) => method === verb && pattern.test(path);
    const commonRead = is('GET', /^\/(?:categories|equipment|events|events\/[^/]+|qr\/gallery|notifications|dashboard\/summary)$/);
    if (role === 'USER' && (commonRead || is('POST', /^\/notifications\/[^/]+\/read$/))) return next();
    const ownAvailability = is('GET', /^\/availability\/me$/) || is('POST', /^\/availability\/me\/(?:rules|overrides)$/) || (['PUT', 'DELETE'].includes(method) && /^\/availability\/me\/(?:rules|overrides)\/[^/]+$/.test(path));
    if (role === 'ADMIN' && (commonRead || is('POST', /^\/notifications\/[^/]+\/read$/) || is('GET', /^\/review\/discrepancies$/) || is('PUT', /^\/review\/discrepancies\/[^/]+\/[^/]+$/) || ownAvailability)) return next();
    if (role === 'ADMIN' && (is('POST', /^\/events\/[^/]+\/scans$/) || is('DELETE', /^\/events\/[^/]+\/scans\/latest$/))) return requireAssignedEvent(req, res, next);
    return res.status(403).json({ error: 'You do not have permission to perform this action.' });
  });

  const localDateIsValid = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  const availabilityAudit = (req, action, details) => db.prepare('INSERT INTO audit_log (user_id, action, details, created_at) VALUES (?, ?, ?, ?)')
    .run(req.session.userId, action, JSON.stringify(details), new Date().toISOString());
  const ownCrewProfile = (req, res) => {
    const crew = db.prepare('SELECT * FROM crew WHERE user_id = ? AND active = 1').get(req.session.userId);
    if (!crew) res.status(409).json({ error: 'Your Admin account is not linked to an active crew profile. Ask a Super Admin to link it.' });
    return crew;
  };
  const validateAvailabilityRule = (body) => {
    const weekday = Number(body?.weekday);
    const startTime = cleanText(body?.startTime, 5);
    const endTime = cleanText(body?.endTime, 5);
    const effectiveFrom = cleanText(body?.effectiveFrom, 10);
    const effectiveUntil = cleanText(body?.effectiveUntil, 10);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || timeInMinutes(startTime) == null || timeInMinutes(endTime) == null || timeInMinutes(endTime) <= timeInMinutes(startTime)) return { error: 'Choose a weekday and a valid start and end time.' };
    if ((effectiveFrom && !localDateIsValid(effectiveFrom)) || (effectiveUntil && !localDateIsValid(effectiveUntil)) || (effectiveFrom && effectiveUntil && effectiveUntil < effectiveFrom)) return { error: 'Choose a valid effective date range.' };
    return { weekday, startTime, endTime, effectiveFrom, effectiveUntil };
  };
  const validateAvailabilityOverride = (body) => {
    const eventDate = cleanText(body?.eventDate, 10);
    const startTime = cleanText(body?.startTime, 5);
    const endTime = cleanText(body?.endTime, 5);
    const status = cleanText(body?.status, 20).toUpperCase();
    if (!localDateIsValid(eventDate) || !['AVAILABLE', 'UNAVAILABLE'].includes(status)) return { error: 'Choose a valid date and availability status.' };
    if (Boolean(startTime) !== Boolean(endTime) || (startTime && (timeInMinutes(startTime) == null || timeInMinutes(endTime) == null || timeInMinutes(endTime) <= timeInMinutes(startTime)))) return { error: 'Set both times for a valid time range, or leave both blank for the full day.' };
    return { eventDate, startTime, endTime, status, note: cleanText(body?.note, 500) };
  };
  const saveOwnAvailabilityRule = (req, res, existingId = null) => {
    const crew = ownCrewProfile(req, res);
    if (!crew) return;
    const values = validateAvailabilityRule(req.body);
    if (values.error) return res.status(400).json({ error: values.error });
    const existing = existingId ? db.prepare('SELECT * FROM crew_availability_rules WHERE id = ? AND crew_id = ?').get(existingId, crew.id) : null;
    if (existingId && !existing) return res.status(404).json({ error: 'Availability rule not found.' });
    const conflicts = db.prepare('SELECT * FROM crew_availability_rules WHERE crew_id = ? AND weekday = ? AND id <> ?').all(crew.id, values.weekday, existingId || '');
    const from = values.effectiveFrom || '0000-00-00';
    const until = values.effectiveUntil || '9999-99-99';
    const overlaps = conflicts.some(rule => {
      const oldFrom = rule.effective_from || '0000-00-00';
      const oldUntil = rule.effective_until || '9999-99-99';
      return from <= oldUntil && oldFrom <= until && timeInMinutes(values.startTime) < timeInMinutes(rule.end_time) && timeInMinutes(rule.start_time) < timeInMinutes(values.endTime);
    });
    if (overlaps) return res.status(409).json({ error: 'This rule overlaps another weekly availability window.' });
    const now = new Date().toISOString();
    const id = existingId || randomUUID();
    if (existing) db.prepare('UPDATE crew_availability_rules SET weekday=?, start_time=?, end_time=?, effective_from=?, effective_until=?, updated_at=? WHERE id=? AND crew_id=?')
      .run(values.weekday, values.startTime, values.endTime, values.effectiveFrom, values.effectiveUntil, now, id, crew.id);
    else db.prepare('INSERT INTO crew_availability_rules (id, crew_id, weekday, start_time, end_time, effective_from, effective_until, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, crew.id, values.weekday, values.startTime, values.endTime, values.effectiveFrom, values.effectiveUntil, now, now);
    availabilityAudit(req, existing ? 'availability_rule_updated' : 'availability_rule_created', { crew_id: crew.id, ...values, rule_id: id });
    res.status(existing ? 200 : 201).json({ id, crew_id: crew.id, ...values, updated_at: now });
  };
  const saveOwnAvailabilityOverride = (req, res, existingId = null) => {
    const crew = ownCrewProfile(req, res);
    if (!crew) return;
    const values = validateAvailabilityOverride(req.body);
    if (values.error) return res.status(400).json({ error: values.error });
    const existing = existingId ? db.prepare('SELECT * FROM crew_availability_overrides WHERE id = ? AND crew_id = ?').get(existingId, crew.id) : null;
    if (existingId && !existing) return res.status(404).json({ error: 'Availability exception not found.' });
    const others = db.prepare('SELECT * FROM crew_availability_overrides WHERE crew_id = ? AND event_date = ? AND id <> ?').all(crew.id, values.eventDate, existingId || '');
    const range = item => item.start_time && item.end_time ? [timeInMinutes(item.start_time), timeInMinutes(item.end_time)] : [0, 1440];
    const [start, end] = range(values);
    if (others.some(item => { const [oldStart, oldEnd] = range(item); return start < oldEnd && oldStart < end; })) return res.status(409).json({ error: 'This exception overlaps another date-specific availability entry.' });
    const now = new Date().toISOString();
    const id = existingId || randomUUID();
    if (existing) db.prepare('UPDATE crew_availability_overrides SET event_date=?, start_time=?, end_time=?, status=?, note=?, updated_at=? WHERE id=? AND crew_id=?')
      .run(values.eventDate, values.startTime, values.endTime, values.status, values.note, now, id, crew.id);
    else db.prepare('INSERT INTO crew_availability_overrides (id, crew_id, event_date, start_time, end_time, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, crew.id, values.eventDate, values.startTime, values.endTime, values.status, values.note, now, now);
    availabilityAudit(req, existing ? 'availability_override_updated' : 'availability_override_created', { crew_id: crew.id, ...values, override_id: id });
    res.status(existing ? 200 : 201).json({ id, crew_id: crew.id, ...values, updated_at: now });
  };

  app.get('/api/availability/me', requireRole('ADMIN'), (req, res) => {
    const crew = ownCrewProfile(req, res);
    if (!crew) return;
    const rules = db.prepare('SELECT * FROM crew_availability_rules WHERE crew_id = ? ORDER BY weekday, start_time').all(crew.id);
    const overrides = db.prepare('SELECT * FROM crew_availability_overrides WHERE crew_id = ? ORDER BY event_date, start_time').all(crew.id);
    const events = db.prepare(`SELECT events.id, events.name, events.event_date, events.setup_time, events.event_start_time, events.event_end_time, events.function_room, events.status
      FROM events JOIN event_crew ON event_crew.event_id = events.id
      WHERE event_crew.crew_id = ? AND events.status NOT IN ('COMPLETED', 'CANCELLED') AND events.event_date >= ?
      ORDER BY events.event_date, events.setup_time`).all(crew.id, todayInAppTimezone());
    res.json({ crew: { id: crew.id, name: crew.name, role: crew.role }, timezone: process.env.APP_TIME_ZONE || 'Asia/Manila', rules, overrides, events });
  });
  app.post('/api/availability/me/rules', requireRole('ADMIN'), (req, res) => saveOwnAvailabilityRule(req, res));
  app.put('/api/availability/me/rules/:id', requireRole('ADMIN'), (req, res) => saveOwnAvailabilityRule(req, res, req.params.id));
  app.delete('/api/availability/me/rules/:id', requireRole('ADMIN'), (req, res) => {
    const crew = ownCrewProfile(req, res); if (!crew) return;
    const result = db.prepare('DELETE FROM crew_availability_rules WHERE id = ? AND crew_id = ?').run(req.params.id, crew.id);
    if (!result.changes) return res.status(404).json({ error: 'Availability rule not found.' });
    availabilityAudit(req, 'availability_rule_deleted', { crew_id: crew.id, rule_id: req.params.id });
    res.json({ deleted: true });
  });
  app.post('/api/availability/me/overrides', requireRole('ADMIN'), (req, res) => saveOwnAvailabilityOverride(req, res));
  app.put('/api/availability/me/overrides/:id', requireRole('ADMIN'), (req, res) => saveOwnAvailabilityOverride(req, res, req.params.id));
  app.delete('/api/availability/me/overrides/:id', requireRole('ADMIN'), (req, res) => {
    const crew = ownCrewProfile(req, res); if (!crew) return;
    const result = db.prepare('DELETE FROM crew_availability_overrides WHERE id = ? AND crew_id = ?').run(req.params.id, crew.id);
    if (!result.changes) return res.status(404).json({ error: 'Availability exception not found.' });
    availabilityAudit(req, 'availability_override_deleted', { crew_id: crew.id, override_id: req.params.id });
    res.json({ deleted: true });
  });

  const appTimezone = () => process.env.APP_TIME_ZONE || 'Asia/Manila';
  const todayInAppTimezone = () => new Intl.DateTimeFormat('en-CA', { timeZone: appTimezone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  app.get('/api/admin/crew-availability', requireRole('SUPER_ADMIN'), (req, res) => {
    const today = todayInAppTimezone();
    const from = cleanText(req.query.from, 10) || today;
    const rawTo = cleanText(req.query.to, 10);
    const to = rawTo || new Date(Date.parse(`${today}T12:00:00Z`) + 30 * 86400000).toISOString().slice(0, 10);
    if (!localDateIsValid(from) || !localDateIsValid(to) || to < from || new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`) > 90 * 86400000) return res.status(400).json({ error: 'Choose a valid date range of up to 90 days.' });
    const crew = db.prepare(`SELECT crew.id, crew.user_id, crew.name, crew.role, crew.phone, crew.active,
      users.display_name AS admin_name, users.active AS admin_active
      FROM crew LEFT JOIN users ON users.id = crew.user_id
      ORDER BY crew.active DESC, crew.name COLLATE NOCASE`).all();
    const result = crew.map(person => ({
      ...person,
      active: Boolean(person.active),
      linked_admin_active: person.admin_active == null ? null : Boolean(person.admin_active),
      rules: db.prepare('SELECT * FROM crew_availability_rules WHERE crew_id = ? ORDER BY weekday, start_time').all(person.id),
      overrides: db.prepare('SELECT * FROM crew_availability_overrides WHERE crew_id = ? AND event_date BETWEEN ? AND ? ORDER BY event_date, start_time').all(person.id, from, to),
      assignments: db.prepare(`SELECT events.id AS event_id, events.name AS event_name, events.event_date, events.setup_time, events.event_start_time, events.event_end_time, events.status,
        event_crew.availability_override, event_crew.override_reason
        FROM event_crew JOIN events ON events.id = event_crew.event_id
        WHERE event_crew.crew_id = ? AND events.event_date BETWEEN ? AND ? AND events.status NOT IN ('COMPLETED', 'CANCELLED')
        ORDER BY events.event_date, events.setup_time`).all(person.id, from, to)
    }));
    res.json({ timezone: appTimezone(), from, to, crew: result });
  });
  app.get('/api/admin/events/:eventId/crew-candidates', requireRole('SUPER_ADMIN'), (req, res) => {
    const event = getEvent(db, req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Event not found.' });
    const currentAssignments = new Map(db.prepare('SELECT crew_id, availability_override, override_reason FROM event_crew WHERE event_id = ?').all(event.id).map(row => [row.crew_id, row]));
    const currentIds = new Set(currentAssignments.keys());
    const crew = db.prepare(`SELECT crew.id, crew.user_id, crew.name, crew.role, crew.active, users.display_name AS admin_name
      FROM crew LEFT JOIN users ON users.id = crew.user_id ORDER BY crew.active DESC, crew.name COLLATE NOCASE`).all();
    const conflicts = crewSchedulingConflicts(db, { date: event.event_date, ...eventSchedule(event), crewIds: crew.map(person => person.id), excludeEventId: event.id });
    const conflictsByCrew = new Map();
    for (const conflict of conflicts) {
      if (!conflictsByCrew.has(conflict.crew_id)) conflictsByCrew.set(conflict.crew_id, []);
      conflictsByCrew.get(conflict.crew_id).push({ eventId: conflict.id, eventName: conflict.name });
    }
    res.json({ event: { id: event.id, name: event.name, event_date: event.event_date, setup_time: event.setup_time, event_start_time: event.event_start_time, event_end_time: event.event_end_time, function_room: event.function_room }, timezone: appTimezone(), candidates: crew.map(person => ({ ...person, active: Boolean(person.active), assigned: currentIds.has(person.id), ...(currentAssignments.get(person.id) || {}), availability: availabilityForCrew(db, person.id, eventSchedule(event)), conflicts: conflictsByCrew.get(person.id) || [] })) });
  });
  app.put('/api/events/:id/crew-assignments', requireRole('SUPER_ADMIN'), (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    if (['COMPLETED', 'CANCELLED'].includes(event.status)) return res.status(409).json({ error: 'Crew assignments are locked for completed or cancelled events.' });
    if (!Array.isArray(req.body?.assignments)) return res.status(400).json({ error: 'Provide an assignments array.' });
    const rawAssignments = req.body.assignments;
    if (rawAssignments.length > 100) return res.status(400).json({ error: 'Assign no more than 100 crew members to one event.' });
    const crewIds = [...new Set(rawAssignments.map(item => cleanText(item?.crewId, 80)).filter(Boolean))];
    if (crewIds.length !== rawAssignments.length) return res.status(400).json({ error: 'Each crew member may be assigned only once.' });
    const overrides = [];
    for (const item of rawAssignments) {
      if (item?.overrideAvailability) {
        const reason = cleanText(item.overrideReason, 500);
        if (reason.length < 3) return res.status(400).json({ error: 'Availability overrides need a reason of at least 3 characters.' });
        overrides.push({ crewId: cleanText(item.crewId, 80), reason });
      }
    }
    if (!validCrewIds(db, crewIds, event.id)) return res.status(400).json({ error: 'One or more selected crew members are inactive or unavailable.' });
    const validation = validateCrewAssignments(db, { event, crewIds, overrides, excludeEventId: event.id });
    if (validation.error) return res.status(409).json(validation);
    saveEventCrewAssignments(db, { eventId: event.id, assignments: validation.assignments, assignedBy: req.session.userId });
    availabilityAudit(req, 'event_crew_assignments_updated', { event_id: event.id, assignments: validation.assignments });
    res.json({ event_id: event.id, assignments: validation.assignments });
  });

  app.get('/api/review/discrepancies', requireRole('ADMIN', 'SUPER_ADMIN'), (req, res) => {
    ensureCompletedEventDiscrepancies(db);
    const assignedOnly = req.session.user.role === 'ADMIN';
    const rows = db.prepare(`
      SELECT d.event_id, events.name AS event_name, events.event_date, events.function_room,
        d.equipment_id, equipment.name AS equipment_name, equipment.category,
        d.detected_at, d.resolution_note,
        (SELECT MAX(scanned_at) FROM scans WHERE event_id = d.event_id AND equipment_id = d.equipment_id AND phase = 'post') AS returned_at
      FROM inventory_discrepancies d
      JOIN events ON events.id = d.event_id
      JOIN equipment ON equipment.id = d.equipment_id
      WHERE d.resolution = 'OPEN' ${assignedOnly ? 'AND events.scan_personnel_id = ?' : ''}
      ORDER BY events.event_date DESC, events.name COLLATE NOCASE, equipment.category COLLATE NOCASE, equipment.name COLLATE NOCASE
    `).all(...(assignedOnly ? [req.session.userId] : []));
    res.json({ discrepancies: rows, total: rows.length });
  });

  app.put('/api/review/discrepancies/:eventId/:equipmentId', requireRole('ADMIN', 'SUPER_ADMIN'), (req, res) => {
    const event = getEvent(db, req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Event not found.' });
    if (req.session.user.role === 'ADMIN' && event.scan_personnel_id !== req.session.userId) return res.status(403).json({ error: 'Only the assigned Admin can review this event.' });
    const equipmentId = cleanText(req.params.equipmentId, 32).toUpperCase();
    const resolution = cleanText(req.body?.resolution, 32).toUpperCase();
    const note = cleanText(req.body?.note, 1000);
    if (!['CONFIRMED_LOST', 'RETURNED_LATE', 'DATA_ENTRY_ERROR', 'OTHER'].includes(resolution)) return res.status(400).json({ error: 'Choose a valid discrepancy resolution.' });
    if (resolution === 'OTHER' && !note) return res.status(400).json({ error: 'Add a note when choosing Other.' });
    const discrepancy = db.prepare("SELECT * FROM inventory_discrepancies WHERE event_id = ? AND equipment_id = ? AND resolution = 'OPEN'").get(event.id, equipmentId);
    if (!discrepancy) return res.status(404).json({ error: 'Open discrepancy not found.' });
    const resolvedAt = new Date().toISOString();
    db.prepare(`
      UPDATE inventory_discrepancies
      SET resolution = ?, resolution_note = ?, resolved_by_user_id = ?, resolved_by_name = ?, resolved_at = ?, updated_at = ?
      WHERE event_id = ? AND equipment_id = ? AND resolution = 'OPEN'
    `).run(resolution, note, req.session.userId, req.session.user.displayName, resolvedAt, resolvedAt, event.id, equipmentId);
    db.prepare('UPDATE equipment SET status = ? WHERE id = ?').run(resolution === 'CONFIRMED_LOST' ? 'Lost' : 'Available', equipmentId);
    db.prepare('INSERT INTO audit_log (event_id, equipment_id, user_id, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(event.id, equipmentId, req.session.userId, 'discrepancy_resolved', JSON.stringify({ resolution, note }), resolvedAt);
    res.json({ ok: true, event_id: event.id, equipment_id: equipmentId, resolution, note, resolved_at: resolvedAt });
  });

  app.get('/api/categories', (_req, res) => {
    res.json(db.prepare('SELECT name FROM categories ORDER BY name COLLATE NOCASE').all().map((row) => row.name));
  });

  app.post('/api/categories', (req, res) => {
    const name = cleanText(req.body?.name, 80);
    if (!name) return res.status(400).json({ error: 'Category name is required.' });
    const result = db.prepare('INSERT OR IGNORE INTO categories (name, created_at) VALUES (?, ?)')
      .run(name, new Date().toISOString());
    if (!result.changes) return res.status(409).json({ error: 'That category already exists.' });
    res.status(201).json({ name });
  });

  app.get('/api/equipment', (req, res) => {
    const search = cleanText(req.query.search, 100);
    const includeArchived = req.query.includeArchived === '1';
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 50, 200));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const searchClause = `(? = '' OR equipment.id LIKE '%' || ? || '%' OR equipment.name LIKE '%' || ? || '%'
      OR equipment.category LIKE '%' || ? || '%' OR equipment.serial_number LIKE '%' || ? || '%'
      OR equipment.asset_tag LIKE '%' || ? || '%' OR equipment.brand_model LIKE '%' || ? || '%'
      OR equipment.company LIKE '%' || ? || '%' OR equipment.assigned_to LIKE '%' || ? || '%'
      OR equipment.status LIKE '%' || ? || '%')`;
    const searchParams = [includeArchived ? 1 : 0, search, ...Array(9).fill(search)];
    const rows = db.prepare(`
      SELECT 
        equipment.*,
        COUNT(DISTINCT event_items.event_id) AS event_count,
        (SELECT events.id FROM scans 
         JOIN events ON events.id = scans.event_id 
         WHERE scans.equipment_id = equipment.id 
         ORDER BY scans.scanned_at DESC LIMIT 1) AS last_event_id,
        (SELECT events.name FROM scans 
         JOIN events ON events.id = scans.event_id 
         WHERE scans.equipment_id = equipment.id 
         ORDER BY scans.scanned_at DESC LIMIT 1) AS last_event_name
      FROM equipment
      LEFT JOIN event_items ON event_items.equipment_id = equipment.id
      WHERE (? = 1 OR equipment.archived = 0)
        AND ${searchClause}
      GROUP BY equipment.id
      ORDER BY equipment.category, equipment.name, equipment.id
      LIMIT ? OFFSET ?
    `).all(...searchParams, limit, offset);
    const total = db.prepare(`
      SELECT COUNT(*) AS c FROM equipment
      WHERE (? = 1 OR equipment.archived = 0)
        AND ${searchClause}
    `).get(...searchParams).c;
    const visibleRows = rows.map((item) => {
      if (req.session.user.role === 'SUPER_ADMIN') return { ...item, archived: Boolean(item.archived) };
      const { id, name, category, serial_number, asset_tag, image_filename, status, inventory_condition, archived } = item;
      return { id, name, category, serial_number, asset_tag, image_filename, status, inventory_condition, archived: Boolean(archived) };
    });
    res.json({ equipment: visibleRows, total, limit, offset, hasMore: offset + limit < total });
  });

  app.post('/api/equipment', imageUpload.single('image'), async (req, res, next) => {
    const name = cleanText(req.body?.name, 120);
    const category = cleanText(req.body?.category, 80);
    const serialNumber = cleanText(req.body?.serialNumber, 120);
    const assetTag = cleanText(req.body?.assetTag, 120);
    const quantity = Number(req.body?.quantity ?? 1);
    if (!name || !category || !Number.isInteger(quantity) || quantity < 1 || quantity > 500) {
      return res.status(400).json({ error: 'Name, category, and a quantity from 1 to 500 are required.' });
    }
    if (quantity > 1 && (serialNumber || assetTag)) {
      return res.status(400).json({ error: 'Add serial-numbered or tagged items one at a time.' });
    }
    const createdAt = new Date().toISOString();
    let imageFilename = null;
    try {
      imageFilename = await saveEquipmentImage(req.file, uploadDirectory);
      const insert = db.prepare(`
        INSERT INTO equipment (id, name, category, created_at, serial_number, asset_tag, image_filename)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const createMany = db.transaction(() => Array.from({ length: quantity }, () => {
        const id = nextEquipmentId(db, category);
        insert.run(id, name, category, createdAt, serialNumber, assetTag, imageFilename);
        return { id, name, category, serial_number: serialNumber, asset_tag: assetTag, image_filename: imageFilename, created_at: createdAt, archived: false };
      }));
      db.prepare('INSERT OR IGNORE INTO categories (name, created_at) VALUES (?, ?)').run(category, createdAt);
      return res.status(201).json(createMany());
    } catch (error) {
      await removeUnusedImage(db, uploadDirectory, imageFilename).catch(() => {});
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'That serial number or asset tag is already in use.' });
      }
      return next(error);
    }
  });

  app.post('/api/equipment/import', workbookUpload.single('file'), async (req, res, next) => {
    if (!req.file) return res.status(400).json({ error: 'Choose an .xlsx workbook to import.' });
    if (!/\.xlsx$/i.test(req.file.originalname || '')) {
      return res.status(400).json({ error: 'Use an .xlsx workbook. Legacy .xls files are not supported.' });
    }

    let parsed;
    try {
      parsed = await parseEquipmentWorkbook(req.file.buffer);
    } catch {
      return res.status(400).json({ error: 'The workbook could not be read. Save it as .xlsx and try again.' });
    }

    const errors = [...parsed.errors];
    const createdAt = new Date().toISOString();
    let imported = 0;
    const insert = db.prepare(`
      INSERT INTO equipment (
        id, name, category, created_at, serial_number, asset_tag, company, asset_type,
        brand_model, department, assigned_to, inventory_condition, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const saveRows = db.transaction(() => {
      for (const [index, item] of parsed.rows.entries()) {
        try {
          const id = nextEquipmentId(db, item.category);
          insert.run(id, item.name, item.category, createdAt, item.serialNumber || '', item.assetTag || '',
            item.company || '', item.assetType || '', item.brandModel || '', item.department || '',
            item.assignedTo || '', item.inventoryCondition || '', item.status || '');
          db.prepare('INSERT OR IGNORE INTO categories (name, created_at) VALUES (?, ?)').run(item.category, createdAt);
          imported++;
        } catch (error) {
          if (error.code !== 'SQLITE_CONSTRAINT_UNIQUE') throw error;
          errors.push({ row: parsed.rowNumbers?.[index] ?? index + 2, error: 'Serial number or asset tag is already in use.' });
        }
      }
    });

    try {
      saveRows();
      res.json({ imported, skipped: errors.length, errors: errors.slice(0, 100) });
    } catch (error) {
      return next(error);
    }
  });

  app.put('/api/equipment/:id', imageUpload.single('image'), async (req, res, next) => {
    const name = cleanText(req.body?.name, 120);
    const category = cleanText(req.body?.category, 80);
    if (!name || !category) return res.status(400).json({ error: 'Name and category are required.' });
    const existing = db.prepare('SELECT * FROM equipment WHERE id = ? AND archived = 0').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Active equipment item not found.' });
    let newImageFilename = null;
    try {
      newImageFilename = await saveEquipmentImage(req.file, uploadDirectory);
      const imageFilename = newImageFilename || (req.body?.removeImage === 'true' ? null : existing.image_filename);
      db.prepare(`
        UPDATE equipment SET name = ?, category = ?, serial_number = ?, asset_tag = ?, image_filename = ?
        WHERE id = ? AND archived = 0
      `).run(name, category, cleanText(req.body?.serialNumber, 120), cleanText(req.body?.assetTag, 120), imageFilename, req.params.id);
      db.prepare('INSERT OR IGNORE INTO categories (name, created_at) VALUES (?, ?)').run(category, new Date().toISOString());
      if (imageFilename !== existing.image_filename) await removeUnusedImage(db, uploadDirectory, existing.image_filename);
      res.json(db.prepare('SELECT * FROM equipment WHERE id = ?').get(req.params.id));
    } catch (error) {
      if (newImageFilename) await removeUnusedImage(db, uploadDirectory, newImageFilename).catch(() => {});
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'That serial number or asset tag is already in use.' });
      }
      return next(error);
    }
  });

  app.post('/api/equipment/:id/restore', requireRole('SUPER_ADMIN'), (req, res) => {
    const item = db.prepare('SELECT * FROM equipment WHERE id = ? AND archived = 0').get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Active equipment item not found.' });
    const now = new Date().toISOString();
    const restore = db.transaction(() => {
      db.prepare("UPDATE equipment SET status = 'Available' WHERE id = ?").run(item.id);
      db.prepare('INSERT INTO audit_log (equipment_id, user_id, action, details, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(item.id, req.session.userId, 'equipment_restored', JSON.stringify({ from_status: item.status, to_status: 'Available' }), now);
    });
    restore();
    res.json(db.prepare('SELECT * FROM equipment WHERE id = ?').get(item.id));
  });

  app.delete('/api/equipment/:id', async (req, res, next) => {
    const item = db.prepare('SELECT * FROM equipment WHERE id = ?').get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Equipment item not found.' });
    const referenced = db.prepare(`
      SELECT EXISTS(SELECT 1 FROM event_items WHERE equipment_id = ?) OR
        EXISTS(SELECT 1 FROM scans WHERE equipment_id = ?) OR
        EXISTS(SELECT 1 FROM repairs WHERE equipment_id = ?) AS used
    `).get(item.id, item.id, item.id).used;
    if (referenced) {
      db.prepare('UPDATE equipment SET archived = 1 WHERE id = ?').run(item.id);
      return res.json({ archived: true });
    }
    db.prepare('DELETE FROM equipment WHERE id = ?').run(item.id);
    try {
      await removeUnusedImage(db, uploadDirectory, item.image_filename);
      return res.json({ archived: false });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/api/equipment/:id/history', (req, res) => {
    const item = db.prepare('SELECT * FROM equipment WHERE id = ?').get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Equipment item not found.' });
    const history = db.prepare(`
      SELECT 
        'scan' AS type,
        scans.scanned_at AS date,
        scans.phase || ' scan \u00b7 ' || events.name AS title,
        CASE 
          WHEN scans.issue = 1 THEN 'Issue: ' || COALESCE(scans.note, 'Flagged')
          ELSE 'No issue flagged'
        END || COALESCE(' \u00b7 ' || scans.condition, '') AS details
      FROM scans JOIN events ON events.id = scans.event_id
      WHERE scans.equipment_id = ?
      UNION ALL
      SELECT 
        'repair' AS type,
        repairs.repaired_at AS date,
        'Repair \u00b7 ' || events.name || ' \u00b7 ' || repairs.repaired_by AS title,
        repairs.work_performed || CASE WHEN repairs.needs_attention = 1 THEN ' \u00b7 Still needs attention' ELSE '' END AS details
      FROM repairs JOIN events ON events.id = repairs.event_id
      WHERE repairs.equipment_id = ?
      ORDER BY date DESC
    `).all(item.id, item.id);
    res.json({ equipment: item, history });
  });

  app.get('/api/events', (req, res) => {
    const completed = req.query?.completed === '1' || String(req.query?.status || '').toUpperCase() === 'COMPLETED' ? 1 : 0;
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 50, 200));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const clauses = [completed ? "events.status = 'COMPLETED'" : "events.status <> 'COMPLETED'"];
    const params = [];
    const search = cleanText(req.query.q, 120);
    const dateFrom = cleanText(req.query.dateFrom, 10);
    const dateTo = cleanText(req.query.dateTo, 10);
    const room = cleanText(req.query.room, 120);
    const status = cleanText(req.query.status, 20).toUpperCase();
    const crewId = cleanText(req.query.crewId, 80);
    const scanPersonnelId = cleanText(req.query.scanPersonnelId, 80);
    if (search) { clauses.push('(events.name LIKE ? OR events.organizer LIKE ? OR events.function_room LIKE ? OR events.client_package LIKE ?)'); params.push(...Array(4).fill(`%${search}%`)); }
    if (dateFrom && localDateIsValid(dateFrom)) { clauses.push('events.event_date >= ?'); params.push(dateFrom); }
    if (dateTo && localDateIsValid(dateTo)) { clauses.push('events.event_date <= ?'); params.push(dateTo); }
    if (room) { clauses.push('events.function_room LIKE ?'); params.push(`%${room}%`); }
    if (eventStatuses.has(status)) { clauses.push('events.status = ?'); params.push(status); }
    if (crewId) { clauses.push('EXISTS (SELECT 1 FROM event_crew ec WHERE ec.event_id = events.id AND ec.crew_id = ?)'); params.push(crewId); }
    if (scanPersonnelId) { clauses.push('events.scan_personnel_id = ?'); params.push(scanPersonnelId); }
    const where = clauses.join(' AND ');
    const events = db.prepare(`
      SELECT 
        events.*,
        COUNT(DISTINCT event_items.equipment_id) AS kit_count,
        (SELECT group_concat(c.name, ', ') FROM event_crew ec JOIN crew c ON c.id = ec.crew_id WHERE ec.event_id = events.id) AS assigned_crew_names,
        COUNT(DISTINCT CASE WHEN scans.phase = 'pre' THEN scans.equipment_id END) AS pre_count,
        COUNT(DISTINCT CASE WHEN scans.phase = 'post' THEN scans.equipment_id END) AS post_count
      FROM events
      LEFT JOIN event_items ON event_items.event_id = events.id
      LEFT JOIN scans ON scans.event_id = events.id
      WHERE ${where}
      GROUP BY events.id
      ORDER BY events.event_date DESC, events.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset);
    const total = db.prepare(`SELECT COUNT(*) AS c FROM events WHERE ${where}`).get(...params).c;
    res.json({ events, total, limit, offset, hasMore: offset + limit < total });
  });

  app.post('/api/events', (req, res) => {
    const name = cleanText(req.body?.name, 160);
    const eventDate = cleanText(req.body?.date, 10);
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? new Date(`${eventDate}T00:00:00.000Z`) : null;
    if (!name || !parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== eventDate) {
      return res.status(400).json({ error: 'Event name and a valid event date are required.' });
    }
    const onCallNames = cleanText(req.body?.onCallNames, 500);
    const onCallCount = Number.isFinite(Number(req.body?.onCallCount)) ? Math.max(0, Math.floor(Number(req.body.onCallCount))) : 0;
    const clientPackage = cleanText(req.body?.clientPackage, 160);
    const functionRoom = cleanText(req.body?.functionRoom, 160);
    const organizer = cleanText(req.body?.organizer, 160);
    const avLead = cleanText(req.body?.avLead, 160);
    const setupTime = cleanText(req.body?.setupTime, 10);
    const eventStartTime = cleanText(req.body?.eventStartTime, 10);
    const eventEndTime = cleanText(req.body?.eventEndTime, 10);
    const scanPersonnelId = cleanText(req.body?.scanPersonnelId, 80) || null;
    const status = cleanText(req.body?.status, 20).toUpperCase() || 'UPCOMING';
    if (!['DRAFT', 'UPCOMING'].includes(status)) return res.status(400).json({ error: 'New events must be Draft or Upcoming.' });
    if (req.body?.onCallCrewIds !== undefined && !Array.isArray(req.body.onCallCrewIds)) return res.status(400).json({ error: 'Choose one or more crew members.' });
    const requestedCrewIds = Array.isArray(req.body?.onCallCrewIds) ? req.body.onCallCrewIds : (req.body?.onCallCrewId ? [req.body.onCallCrewId] : []);
    if (requestedCrewIds.length > 100) return res.status(400).json({ error: 'Assign no more than 100 crew members to one event.' });
    const onCallCrewIds = [...new Set(requestedCrewIds.map(id => cleanText(id, 80)).filter(Boolean))];
    if (scanPersonnelId && !db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'ADMIN' AND active = 1").get(scanPersonnelId)) return res.status(400).json({ error: 'Equipment Scan Personnel must be an active Admin.' });
    if (!validCrewIds(db, onCallCrewIds)) return res.status(400).json({ error: 'One or more selected crew members are inactive or unavailable.' });
    const scheduleStart = timeInMinutes(setupTime, eventStartTime);
    const eventStartMinutes = timeInMinutes(eventStartTime);
    const scheduleEnd = timeInMinutes(eventEndTime, eventStartTime);
    if ((setupTime && scheduleStart == null) || (eventStartTime && eventStartMinutes == null) || (eventEndTime && scheduleEnd == null) || (scheduleStart != null && eventStartMinutes != null && scheduleStart > eventStartMinutes) || (eventStartMinutes != null && scheduleEnd != null && scheduleEnd <= eventStartMinutes)) return res.status(400).json({ error: 'Set valid event times in setup, start, and end order.' });
    const conflicts = crewSchedulingConflicts(db, { date: eventDate, start: scheduleStart, end: scheduleEnd, crewIds: onCallCrewIds });
    if (conflicts.length) return res.status(409).json({ error: `Crew scheduling conflict: ${conflicts.map(item => `${item.crew_name} is assigned to ${item.name}`).join('; ')}.` });
    const event = { id: randomUUID(), name, event_date: eventDate, created_at: new Date().toISOString(), on_call_names: onCallNames, on_call_count: onCallCount, on_call_crew_ids: onCallCrewIds, client_package: clientPackage, function_room: functionRoom, organizer, av_lead: avLead, setup_time: setupTime, event_start_time: eventStartTime, event_end_time: eventEndTime, status, scan_personnel_id: scanPersonnelId };
    const createEvent = db.transaction(() => {
      db.prepare('INSERT INTO events (id, name, event_date, created_at, on_call_names, on_call_count, on_call_crew_id, client_package, function_room, organizer, av_lead, setup_time, event_start_time, event_end_time, scan_personnel_id, status) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(event.id, event.name, event.event_date, event.created_at, event.on_call_names, event.on_call_count, event.client_package, event.function_room, event.organizer, event.av_lead, event.setup_time, event.event_start_time, event.event_end_time, event.scan_personnel_id, status);
      const assignCrew = db.prepare('INSERT INTO event_crew (event_id, crew_id, assigned_at) VALUES (?, ?, ?)');
      for (const crewId of onCallCrewIds) assignCrew.run(event.id, crewId, event.created_at);
      if (scanPersonnelId) addNotification(db, scanPersonnelId, event.id, 'EVENT_ASSIGNED', `You have been assigned to scan equipment for ${name}.`);
    });
    createEvent();
    res.status(201).json(event);
  });

  app.put('/api/events/:id', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const name = cleanText(req.body?.name, 160) || event.name;
    const eventDate = cleanText(req.body?.date, 10) || event.event_date;
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? new Date(`${eventDate}T00:00:00.000Z`) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== eventDate) return res.status(400).json({ error: 'A valid event date is required.' });
    const onCallNames = req.body?.onCallNames === undefined ? event.on_call_names : cleanText(req.body.onCallNames, 500);
    const onCallCount = Number.isFinite(Number(req.body?.onCallCount)) ? Math.max(0, Math.floor(Number(req.body.onCallCount))) : event.on_call_count;
    const clientPackage = cleanText(req.body?.clientPackage, 160);
    const functionRoom = cleanText(req.body?.functionRoom, 160);
    const organizer = req.body?.organizer === undefined ? event.organizer : cleanText(req.body.organizer, 160);
    const avLead = req.body?.avLead === undefined ? event.av_lead : cleanText(req.body.avLead, 160);
    const setupTime = req.body?.setupTime === undefined ? event.setup_time : cleanText(req.body.setupTime, 10);
    const eventStartTime = req.body?.eventStartTime === undefined ? event.event_start_time : cleanText(req.body.eventStartTime, 10);
    const eventEndTime = req.body?.eventEndTime === undefined ? event.event_end_time : cleanText(req.body.eventEndTime, 10);
    const scanPersonnelId = req.body?.scanPersonnelId === undefined ? event.scan_personnel_id : (cleanText(req.body.scanPersonnelId, 80) || null);
    if (req.body?.onCallCrewIds !== undefined && !Array.isArray(req.body.onCallCrewIds)) return res.status(400).json({ error: 'Choose one or more crew members.' });
    const requestedCrewIds = Array.isArray(req.body?.onCallCrewIds) ? req.body.onCallCrewIds
      : req.body?.onCallCrewId !== undefined ? (req.body.onCallCrewId ? [req.body.onCallCrewId] : [])
        : assignedCrewIds(db, event.id);
    if (requestedCrewIds.length > 100) return res.status(400).json({ error: 'Assign no more than 100 crew members to one event.' });
    const onCallCrewIds = [...new Set(requestedCrewIds.map(id => cleanText(id, 80)).filter(Boolean))];
    if (req.body?.availabilityOverrides !== undefined && !Array.isArray(req.body.availabilityOverrides)) return res.status(400).json({ error: 'Availability overrides must be an array.' });
    const availabilityOverrides = (req.body?.availabilityOverrides || []).map(item => ({ crewId: cleanText(item?.crewId, 80), reason: cleanText(item?.reason, 500) }));
    if (availabilityOverrides.some(item => !onCallCrewIds.includes(item.crewId) || item.reason.length < 3)) return res.status(400).json({ error: 'Each availability override must identify an assigned crew member and include a reason.' });
    if (scanPersonnelId && !db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'ADMIN' AND active = 1").get(scanPersonnelId)) return res.status(400).json({ error: 'Equipment Scan Personnel must be an active Admin.' });
    if (!validCrewIds(db, onCallCrewIds, event.id)) return res.status(400).json({ error: 'One or more selected crew members are inactive or unavailable.' });
    const scheduleStart = timeInMinutes(setupTime, eventStartTime);
    const eventStartMinutes = timeInMinutes(eventStartTime);
    const scheduleEnd = timeInMinutes(eventEndTime, eventStartTime);
    if ((setupTime && scheduleStart == null) || (eventStartTime && eventStartMinutes == null) || (eventEndTime && scheduleEnd == null) || (scheduleStart != null && eventStartMinutes != null && scheduleStart > eventStartMinutes) || (eventStartMinutes != null && scheduleEnd != null && scheduleEnd <= eventStartMinutes)) return res.status(400).json({ error: 'Set valid event times in setup, start, and end order.' });
    const assignmentValidation = validateCrewAssignments(db, { event: { event_date: eventDate, setup_time: setupTime, event_start_time: eventStartTime, event_end_time: eventEndTime }, crewIds: onCallCrewIds, overrides: availabilityOverrides, excludeEventId: event.id });
    const lockedCrew = ['COMPLETED', 'CANCELLED'].includes(event.status);
    const existingCrewIds = assignedCrewIds(db, event.id).sort();
    if (lockedCrew && JSON.stringify([...onCallCrewIds].sort()) !== JSON.stringify(existingCrewIds)) return res.status(409).json({ error: 'Crew assignments are locked for completed or cancelled events.' });
    if (!lockedCrew && assignmentValidation.error) return res.status(409).json(assignmentValidation);
    const assignmentRows = lockedCrew
      ? db.prepare('SELECT crew_id, availability_override, override_reason FROM event_crew WHERE event_id = ?').all(event.id)
      : (assignmentValidation.assignments || onCallCrewIds.map(crewId => ({ crew_id: crewId, availability_override: 0, override_reason: '' })));
    const updateEvent = db.transaction(() => {
      db.prepare('UPDATE events SET name=?, event_date=?, on_call_names=?, on_call_count=?, on_call_crew_id=NULL, client_package=?, function_room=?, organizer=?, av_lead=?, setup_time=?, event_start_time=?, event_end_time=?, scan_personnel_id=? WHERE id=?')
        .run(name, eventDate, onCallNames, onCallCount, clientPackage, functionRoom, organizer, avLead, setupTime, eventStartTime, eventEndTime, scanPersonnelId, event.id);
      db.prepare('DELETE FROM event_crew WHERE event_id = ?').run(event.id);
      const assignCrew = db.prepare('INSERT INTO event_crew (event_id, crew_id, assigned_at, assigned_by_user_id, availability_override, override_reason) VALUES (?, ?, ?, ?, ?, ?)');
      const assignedAt = new Date().toISOString();
      for (const assignment of assignmentRows) assignCrew.run(event.id, assignment.crew_id, assignedAt, req.session.userId, assignment.availability_override, assignment.override_reason);
      if (assignmentRows.some(item => item.availability_override)) availabilityAudit(req, 'event_crew_availability_override', { event_id: event.id, assignments: assignmentRows.filter(item => item.availability_override) });
      if (scanPersonnelId && scanPersonnelId !== event.scan_personnel_id) addNotification(db, scanPersonnelId, event.id, 'EVENT_ASSIGNED', `You have been assigned to scan equipment for ${name}.`);
    });
    updateEvent();
    res.json({ ...event, name, event_date: eventDate, on_call_names: onCallNames, on_call_count: onCallCount, on_call_crew_ids: onCallCrewIds, client_package: clientPackage, function_room: functionRoom, organizer, av_lead: avLead, setup_time: setupTime, event_start_time: eventStartTime, event_end_time: eventEndTime, scan_personnel_id: scanPersonnelId });
  });
  app.put('/api/events/:id/status', requireRole('SUPER_ADMIN'), (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const status = cleanText(req.body?.status, 20).toUpperCase();
    if (!eventStatuses.has(status)) return res.status(400).json({ error: 'Choose a valid event status.' });
    const completedAt = status === 'COMPLETED' ? (event.completed_at || new Date().toISOString()) : null;
    db.prepare('UPDATE events SET status = ?, completed = ?, completed_at = ? WHERE id = ?').run(status, status === 'COMPLETED' ? 1 : 0, completedAt, event.id);
    db.prepare('INSERT INTO audit_log (event_id, user_id, action, details, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(event.id, req.session.userId, 'event_status_updated', JSON.stringify({ from: event.status, to: status }), new Date().toISOString());
    if (event.scan_personnel_id && status !== event.status) addNotification(db, event.scan_personnel_id, event.id, 'EVENT_STATUS', `${event.name} status changed to ${status.replaceAll('_', ' ').toLowerCase()}.`);
    res.json({ id: event.id, status, completed_at: completedAt });
  });
  app.post('/api/events/:id/complete', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const now = new Date().toISOString();
    db.prepare("UPDATE events SET completed = 1, completed_at = ?, status = 'COMPLETED' WHERE id = ?").run(now, event.id);
    res.json({ ok: true });
  });
  app.get('/api/events/:id', (req, res) => {
    const existingEvent = requireEvent(db, req.params.id, res);
    if (!existingEvent) return;
    const event = db.prepare('SELECT * FROM events WHERE id = ?').get(existingEvent.id);
    event.on_call_crew = db.prepare(`SELECT crew.id, crew.name, crew.role, crew.photo_url, event_crew.availability_override, event_crew.override_reason
      FROM event_crew JOIN crew ON crew.id = event_crew.crew_id WHERE event_crew.event_id = ? ORDER BY crew.name COLLATE NOCASE`).all(event.id);
    const scans = db.prepare(`
      SELECT scans.*, equipment.name AS equipment_name, equipment.category AS equipment_category,
        COALESCE(NULLIF(scans.scanned_by_name, ''), (SELECT display_name FROM users WHERE id = scans.scanned_by_user_id)) AS scanned_by
      FROM scans JOIN equipment ON equipment.id = scans.equipment_id
      WHERE scans.event_id = ? ORDER BY scans.id DESC
    `).all(event.id);
    const canReview = req.session.user.role === 'SUPER_ADMIN' || (req.session.user.role === 'ADMIN' && event.scan_personnel_id === req.session.userId);
    if (canReview) ensureCompletedEventDiscrepancies(db, event.id);
    res.json({ event, kit: eventChecklist(db, event.id), scans, repairs: eventRepairs(db, event.id), discrepancies: canReview ? eventDiscrepancies(db, event.id) : [] });
  });

  app.post('/api/events/:id/kit', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const { mode } = req.body || {};
    let ids = [];
    if (mode === 'all') {
      ids = db.prepare('SELECT id FROM equipment WHERE archived = 0').all().map((row) => row.id);
    } else if (mode === 'categories' && Array.isArray(req.body.categories)) {
      if (req.body.categories.length > 100) return res.status(400).json({ error: 'Choose no more than 100 categories at once.' });
      const categories = req.body.categories.map((value) => cleanText(value, 80)).filter(Boolean);
      if (categories.length) {
        ids = db.prepare(`SELECT id FROM equipment WHERE archived = 0 AND category IN (${categories.map(() => '?').join(',')})`)
          .all(...categories).map((row) => row.id);
      }
    } else if (mode === 'ids' && Array.isArray(req.body.ids)) {
      if (req.body.ids.length > 500) return res.status(400).json({ error: 'Add no more than 500 equipment IDs at once.' });
      ids = [...new Set(req.body.ids.map((value) => cleanText(value, 32)).filter(Boolean))];
      const found = ids.length ? db.prepare(`SELECT id FROM equipment WHERE archived = 0 AND id IN (${ids.map(() => '?').join(',')})`)
        .all(...ids).map((row) => row.id) : [];
      if (found.length !== ids.length) return res.status(400).json({ error: 'One or more equipment IDs are invalid or archived.' });
    } else if (mode === 'copy' && cleanText(req.body.sourceEventId, 80)) {
      const sourceEventId = cleanText(req.body.sourceEventId, 80);
      if (!getEvent(db, sourceEventId)) return res.status(404).json({ error: 'Source event not found.' });
      ids = db.prepare('SELECT equipment_id AS id FROM event_items WHERE event_id = ?')
        .all(sourceEventId).map((row) => row.id);
    } else {
      return res.status(400).json({ error: 'Choose all, categories, IDs, or a previous event to build the kit.' });
    }
    const addItems = db.transaction(() => {
      const add = db.prepare('INSERT OR IGNORE INTO event_items (event_id, equipment_id, added_at) VALUES (?, ?, ?)');
      let added = 0;
      for (const id of ids) added += add.run(event.id, id, new Date().toISOString()).changes;
      return added;
    });
    res.json({ added: addItems(), kit_count: db.prepare('SELECT COUNT(*) AS count FROM event_items WHERE event_id = ?').get(event.id).count });
  });

  app.delete('/api/events/:id', (req, res) => {
    const result = db.prepare('DELETE FROM events WHERE id = ?').run(req.params.id);
    if (!result.changes) return res.status(404).json({ error: 'Event not found.' });
    res.json({ deleted: true });
  });

  app.post('/api/events/:id/scans', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const equipmentId = cleanText(req.body?.equipmentId, 32).toUpperCase();
    const phase = req.body?.phase;
    const issue = req.body?.issue ?? false;
    const note = cleanText(req.body?.note, 500);
    const condition = req.body?.condition || null;
    const rawIdempotencyKey = req.headers['idempotency-key'] || req.body?.idempotencyKey;
    const idempotencyKey = rawIdempotencyKey ? cleanText(rawIdempotencyKey, 128) : '';
    if (!equipmentId || !['pre', 'post'].includes(phase) || typeof issue !== 'boolean' ||
      (phase === 'post' && !conditions.has(condition)) || (condition && !conditions.has(condition))) {
      return res.status(400).json({ error: 'A valid equipment ID, phase, and condition are required.' });
    }
    const equipment = db.prepare('SELECT id, status FROM equipment WHERE id = ? AND archived = 0').get(equipmentId);
    if (!equipment) return res.status(404).json({ error: 'Equipment ID not found in the register.' });
    if (phase === 'pre' && equipment.status === 'Lost') return res.status(409).json({ error: `${equipmentId} is marked Lost. Restore it to Available from the Equipment view before deploying.` });

    if (idempotencyKey) {
      const existing = db.prepare('SELECT * FROM scans WHERE idempotency_key = ?').get(idempotencyKey);
      if (existing) {
        if (existing.event_id !== event.id || existing.equipment_id !== equipmentId || existing.phase !== phase) return res.status(409).json({ error: 'This scan retry key is already in use.' });
        return res.status(201).json({ id: existing.id, event_id: existing.event_id, equipment_id: existing.equipment_id, phase: existing.phase, scanned_at: existing.scanned_at, issue: Boolean(existing.issue), note: existing.note, condition: existing.condition });
      }
    }

    const lateReturn = phase === 'post' && Boolean(db.prepare("SELECT 1 FROM scans pre WHERE pre.event_id = ? AND pre.equipment_id = ? AND pre.phase = 'pre' AND NOT EXISTS (SELECT 1 FROM scans post WHERE post.event_id = pre.event_id AND post.equipment_id = pre.equipment_id AND post.phase = 'post')").get(event.id, equipmentId));
    if (event.status === 'CANCELLED' || ((event.completed || event.status === 'COMPLETED') && !lateReturn)) return res.status(409).json({ error: 'Completed or cancelled events are read-only, except for recording a return that needs review.' });

    if (phase === 'post' && !db.prepare("SELECT 1 FROM scans WHERE event_id = ? AND equipment_id = ? AND phase = 'pre' LIMIT 1").get(event.id, equipmentId)) {
      return res.status(409).json({ error: 'This item was not logged as deployed for this event.' });
    }
    const duplicateScan = db.prepare('SELECT id, scanned_at FROM scans WHERE event_id = ? AND equipment_id = ? AND phase = ? LIMIT 1')
      .get(event.id, equipmentId, phase);
    if (duplicateScan) {
      const phaseLabel = phase === 'pre' ? 'PRE load-in' : 'POST load-out';
      return res.status(409).json({ error: `${equipmentId} is already scanned for ${phaseLabel} in this event.` });
    }
    const postConflict = phase === 'post' && db.prepare(`
      SELECT active_event.name AS event_name FROM scans deployed
      JOIN events active_event ON active_event.id = deployed.event_id
      WHERE deployed.equipment_id = ? AND deployed.phase = 'pre'
        AND active_event.id <> ? AND active_event.status NOT IN ('COMPLETED', 'CANCELLED')
        AND NOT EXISTS (SELECT 1 FROM scans returned WHERE returned.event_id = deployed.event_id AND returned.equipment_id = deployed.equipment_id AND returned.phase = 'post')
      LIMIT 1
    `).get(equipmentId, event.id);
    if (postConflict) return res.status(409).json({ error: `This item is still deployed to "${postConflict.event_name}".` });
    const preConflict = phase === 'pre' && db.prepare(`
      SELECT active_event.name AS event_name FROM scans deployed
      JOIN events active_event ON active_event.id = deployed.event_id
      WHERE deployed.equipment_id = ? AND deployed.phase = 'pre'
        AND active_event.id <> ?
        AND active_event.status <> 'CANCELLED'
        AND NOT EXISTS (
          SELECT 1 FROM scans returned
          WHERE returned.event_id = deployed.event_id AND returned.equipment_id = deployed.equipment_id AND returned.phase = 'post'
        )
        AND NOT EXISTS (
          SELECT 1 FROM inventory_discrepancies reviewed
          WHERE reviewed.event_id = deployed.event_id AND reviewed.equipment_id = deployed.equipment_id AND reviewed.resolution <> 'OPEN'
        )
      LIMIT 1
    `).get(equipmentId, event.id);
    if (preConflict) return res.status(409).json({ error: `This item is still deployed to "${preConflict.event_name}".` });
    
    const scannedAt = new Date().toISOString();
    const addScan = db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO event_items (event_id, equipment_id, added_at) VALUES (?, ?, ?)')
        .run(event.id, equipmentId, scannedAt);
      if (lateReturn) db.prepare(`
        INSERT OR IGNORE INTO inventory_discrepancies (event_id, equipment_id, detected_at, updated_at)
        SELECT ?, ?, MAX(scanned_at), ? FROM scans WHERE event_id = ? AND equipment_id = ? AND phase = 'pre'
      `).run(event.id, equipmentId, scannedAt, event.id, equipmentId);
      const result = db.prepare(`
        INSERT INTO scans (event_id, equipment_id, phase, scanned_at, issue, note, condition, idempotency_key, scanned_by_user_id, scanned_by_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(event.id, equipmentId, phase, scannedAt, issue ? 1 : 0, note, phase === 'post' ? condition : null, idempotencyKey || null, req.session.userId, req.session.user.displayName);
      if (phase === 'pre') {
        db.prepare("UPDATE equipment SET status = 'In Use' WHERE id = ?").run(equipmentId);
      } else {
        db.prepare("UPDATE equipment SET status = 'Available', inventory_condition = ? WHERE id = ?").run(condition, equipmentId);
      }
      if (phase === 'pre' && ['UPCOMING', 'DRAFT'].includes(event.status)) {
        db.prepare("UPDATE events SET status = 'IN_PROGRESS' WHERE id = ?").run(event.id);
      }
      const preCount = db.prepare("SELECT COUNT(DISTINCT equipment_id) AS c FROM scans WHERE event_id = ? AND phase = 'pre'").get(event.id).c;
      const postCount = db.prepare("SELECT COUNT(DISTINCT equipment_id) AS c FROM scans WHERE event_id = ? AND phase = 'post'").get(event.id).c;
      if (!lateReturn && preCount > 0 && phase === 'post' && postCount >= preCount) {
        db.prepare("UPDATE events SET completed = 1, completed_at = ?, status = 'COMPLETED' WHERE id = ?").run(scannedAt, event.id);
      }
      // Auto-resolve discrepancy when post-scan recorded for completed event
      if (event.status === 'COMPLETED' && phase === 'post') {
        db.prepare(`
          UPDATE inventory_discrepancies
          SET returned_at = ?, resolution = 'RETURNED_LATE', updated_at = ?
          WHERE event_id = ? AND equipment_id = ? AND resolution IS NULL
        `).run(scannedAt, scannedAt, event.id, equipmentId);
      }
      db.prepare('INSERT INTO audit_log (event_id, equipment_id, user_id, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(event.id, equipmentId, req.session.userId, 'scan', JSON.stringify({ phase, issue, note, condition: phase === 'post' ? condition : null }), scannedAt);
      return result;
    });
    const result = addScan();
    const missing = reconcileEventScans(db, event.id, phase);
    const alertType = `missing_${phase}_scan`;
    if (missing.length) {
      const alertMessage = `Missing ${phase}-scans: ${missing.join(', ')}`;
      const existingAlert = db.prepare('SELECT id FROM alerts WHERE event_id = ? AND type = ? AND acknowledged_at IS NULL ORDER BY id DESC LIMIT 1').get(event.id, alertType);
      if (existingAlert) {
        db.prepare('UPDATE alerts SET message = ?, created_at = ? WHERE id = ?').run(alertMessage, scannedAt, existingAlert.id);
      } else {
        db.prepare('INSERT INTO alerts (event_id, type, severity, message, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(event.id, alertType, 'warning', alertMessage, scannedAt);
      }
    } else {
      db.prepare('UPDATE alerts SET acknowledged_at = ? WHERE event_id = ? AND type = ? AND acknowledged_at IS NULL').run(scannedAt, event.id, alertType);
    }
    res.status(201).json({
      id: result.lastInsertRowid,
      event_id: event.id,
      equipment_id: equipmentId,
      phase,
      scanned_at: scannedAt,
      issue,
      note,
      condition: phase === 'post' ? condition : null
    });
  });

  app.delete('/api/events/:id/scans/latest', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const phase = req.query.phase;
    if (!['pre', 'post'].includes(phase)) return res.status(400).json({ error: 'Choose pre or post phase.' });
    const scan = db.prepare('SELECT * FROM scans WHERE event_id = ? AND phase = ? ORDER BY id DESC LIMIT 1')
      .get(event.id, phase);
    if (!scan) return res.status(404).json({ error: 'There is no scan to undo.' });
    const undoScan = db.transaction(() => {
      db.prepare('DELETE FROM scans WHERE id = ?').run(scan.id);
      const stillDeployed = db.prepare(`
        SELECT 1 FROM scans deployed
        JOIN events active_event ON active_event.id = deployed.event_id
        WHERE deployed.equipment_id = ? AND deployed.phase = 'pre'
          AND active_event.status <> 'CANCELLED'
          AND NOT EXISTS (
            SELECT 1 FROM scans returned
            WHERE returned.event_id = deployed.event_id AND returned.equipment_id = deployed.equipment_id AND returned.phase = 'post'
          )
        LIMIT 1
      `).get(scan.equipment_id);
      const currentStatus = db.prepare('SELECT status FROM equipment WHERE id = ?').get(scan.equipment_id)?.status;
      if (currentStatus !== 'Lost') {
        db.prepare('UPDATE equipment SET status = ? WHERE id = ?').run(stillDeployed ? 'In Use' : 'Available', scan.equipment_id);
      }
      db.prepare('INSERT INTO audit_log (event_id, equipment_id, user_id, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(event.id, scan.equipment_id, req.session.userId, 'scan_undone', JSON.stringify({ phase, undone_scan_id: scan.id }), new Date().toISOString());
    });
    undoScan();
    res.json({ undone: scan });
  });

  app.post('/api/events/:id/repairs', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const equipmentId = cleanText(req.body?.equipmentId, 32).toUpperCase();
    const repairedBy = cleanText(req.body?.repairedBy, 120);
    const issue = cleanText(req.body?.issue, 500);
    const workPerformed = cleanText(req.body?.workPerformed, 1000);
    const needsAttention = req.body?.needsAttention;
    const sourceScanId = req.body?.sourceScanId ? Number(req.body.sourceScanId) : null;
    if (!equipmentId || !repairedBy || !issue || !workPerformed || typeof needsAttention !== 'boolean') {
      return res.status(400).json({ error: 'Equipment, technician, issue, work performed, and attention status are required.' });
    }
    if (!db.prepare('SELECT id FROM equipment WHERE id = ?').get(equipmentId)) {
      return res.status(404).json({ error: 'Equipment item not found.' });
    }
    if (sourceScanId) {
      const source = db.prepare('SELECT * FROM scans WHERE id = ? AND event_id = ? AND equipment_id = ? AND issue = 1')
        .get(sourceScanId, event.id, equipmentId);
      if (!source) return res.status(400).json({ error: 'The linked issue scan does not match this item and event.' });
    }
    const now = new Date().toISOString();
    const repair = {
      id: randomUUID(),
      event_id: event.id,
      equipment_id: equipmentId,
      source_scan_id: sourceScanId,
      repaired_by: repairedBy,
      repaired_at: now,
      issue,
      work_performed: workPerformed,
      needs_attention: needsAttention,
      created_at: now
    };
    db.prepare(`
      INSERT INTO repairs (id, event_id, equipment_id, source_scan_id, repaired_by, repaired_at, issue, work_performed, needs_attention, created_at)
      VALUES (@id, @event_id, @equipment_id, @source_scan_id, @repaired_by, @repaired_at, @issue, @work_performed, @needs_attention, @created_at)
    `).run({ ...repair, needs_attention: needsAttention ? 1 : 0 });
    // Audit log
    db.prepare('INSERT INTO audit_log (event_id, equipment_id, user_id, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(event.id, equipmentId, req.session.userId, 'repair', JSON.stringify({ source_scan_id: sourceScanId, repaired_by: repairedBy, issue, work_performed: workPerformed, needs_attention: needsAttention }), new Date().toISOString());
    res.status(201).json({ ...repair, ...db.prepare('SELECT name AS equipment_name, category AS equipment_category FROM equipment WHERE id = ?').get(equipmentId) });
  });

  app.get('/api/events/:id/export.csv', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const kit = eventChecklist(db, event.id);
    const repairs = eventRepairs(db, event.id);
    const rows = kit.map((item) => {
      const itemRepairs = repairs.filter((repair) => repair.equipment_id === item.id)
        .map((repair) => `${repair.repaired_at} ${repair.repaired_by}: ${repair.work_performed}${repair.needs_attention ? ' (needs attention)' : ''}`)
        .join(' | ');
      return [item.id, item.name, item.category, item.pre_scanned_at, item.post_scanned_at,
        item.post_condition, item.pre_note || item.post_note, itemRepairs];
    });
    csvResponse(res, `event-${event.id}.csv`, ['ID', 'Equipment', 'Category', 'Pre scanned at', 'Post scanned at', 'Return condition', 'Issue note', 'Repairs'], rows);
  });

  app.get('/api/reports/attention.csv', (_req, res) => {
    const rows = db.prepare(`
      SELECT DISTINCT equipment.id, equipment.name, equipment.category,
        events.name AS event_name, scans.scanned_at, scans.note AS issue_note,
        scans.condition, 'Checklist issue' AS attention_reason
      FROM scans
      JOIN equipment ON equipment.id = scans.equipment_id
      JOIN events ON events.id = scans.event_id
      WHERE scans.issue = 1 OR scans.condition IN ('Needs repair', 'Faulty')
      UNION ALL
      SELECT equipment.id, equipment.name, equipment.category,
        events.name AS event_name, repairs.repaired_at AS scanned_at, repairs.issue AS issue_note,
        NULL AS condition, 'Repair needs attention' AS attention_reason
      FROM repairs
      JOIN equipment ON equipment.id = repairs.equipment_id
      JOIN events ON events.id = repairs.event_id
      WHERE repairs.needs_attention = 1
      ORDER BY scanned_at DESC
    `).all();
    csvResponse(res, 'needs-attention.csv', ['ID', 'Equipment', 'Category', 'Event', 'Recorded at', 'Issue', 'Condition', 'Reason'], rows.map((row) => Object.values(row)));
  });

  app.get('/api/equipment/export.csv', (_req, res) => {
    const rows = db.prepare(`
      SELECT id, name, category, source_category, serial_number, asset_tag, company, asset_type,
        brand_model, department, assigned_to, location, purchase_date, purchase_cost,
        inventory_condition, status, archived, created_at
      FROM equipment ORDER BY category, name, id
    `).all();
    csvResponse(res, 'equipment-register.csv', [
      'ID', 'Name', 'Category', 'Source category', 'Serial number', 'Asset tag', 'Company',
      'Asset type', 'Brand / model', 'Department', 'Assigned to', 'Location', 'Purchase date',
      'Purchase cost', 'Inventory condition', 'Status', 'Archived', 'Created at'
    ], rows.map((row) => [
      row.id, row.name, row.category, row.source_category, row.serial_number, row.asset_tag,
      row.company, row.asset_type, row.brand_model, row.department, row.assigned_to, row.location,
      row.purchase_date, row.purchase_cost, row.inventory_condition, row.status,
      row.archived ? 'Yes' : 'No', row.created_at
    ]));
  });

  app.get('/api/admin/integrity', requireRole('SUPER_ADMIN'), (_req, res) => {
    const issues = [];
    const orphanScans = db.prepare(`
      SELECT COUNT(*) as c FROM scans 
      WHERE event_id NOT IN (SELECT id FROM events)
    `).get().c;
    if (orphanScans) issues.push(`${orphanScans} scans reference deleted events`);
    const missingItems = db.prepare(`
      SELECT COUNT(*) as c FROM scans s
      WHERE NOT EXISTS (SELECT 1 FROM event_items ei 
        WHERE ei.event_id = s.event_id AND ei.equipment_id = s.equipment_id)
    `).get().c;
    if (missingItems) issues.push(`${missingItems} scans missing event_items entry`);
    const incompleteCompleted = db.prepare(`
      SELECT e.id, e.name FROM events e
      WHERE e.completed = 1 
      AND (SELECT COUNT(DISTINCT equipment_id) FROM scans WHERE event_id = e.id AND phase = 'post') 
         < (SELECT COUNT(*) FROM event_items WHERE event_id = e.id)
    `).all();
    if (incompleteCompleted.length) issues.push(`${incompleteCompleted.length} events marked complete but missing post scans`);
    const duplicateIdempotency = db.prepare(`
      SELECT idempotency_key, COUNT(*) as c FROM scans 
      WHERE idempotency_key IS NOT NULL 
      GROUP BY idempotency_key HAVING COUNT(*) > 1
    `).all();
    if (duplicateIdempotency.length) issues.push(`${duplicateIdempotency.length} duplicate idempotency keys found`);
    res.json({ issues, healthy: issues.length === 0 });
  });

  app.get('/media/:filename', requireAuthenticated, (req, res) => {
    if (!/^[a-f0-9-]{36}\.(?:jpg|png|webp)$/.test(req.params.filename)) {
      return res.status(404).json({ error: 'Image not found.' });
    }
    return res.sendFile(req.params.filename, { root: uploadDirectory }, (error) => {
      if (error && !res.headersSent) res.status(error.statusCode || 404).json({ error: 'Image not found.' });
    });
  });

  app.get('/api/qr/gallery', (req, res) => {
    const search = cleanText(req.query.search, 100);
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 50, 200));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const rows = db.prepare(`
      SELECT id, name, category, image_filename
      FROM equipment
      WHERE archived = 0
        AND (? = '' OR id LIKE '%' || ? || '%' OR name LIKE '%' || ? || '%' OR category LIKE '%' || ? || '%')
      ORDER BY category COLLATE NOCASE, name COLLATE NOCASE, id
      LIMIT ? OFFSET ?
    `).all(search, search, search, search, limit, offset);
    const total = db.prepare(`
      SELECT COUNT(*) AS count FROM equipment
      WHERE archived = 0
        AND (? = '' OR id LIKE '%' || ? || '%' OR name LIKE '%' || ? || '%' OR category LIKE '%' || ? || '%')
    `).get(search, search, search, search).count;
    res.json({ qrGallery: rows, total, limit, offset, hasMore: offset + rows.length < total });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
  app.use('/vendor/qrcode-generator', express.static(path.join(projectDirectory, 'node_modules/qrcode-generator/dist')));
  app.use('/vendor/jsqr', express.static(path.join(projectDirectory, 'node_modules/jsqr/dist')));
  app.use(express.static(publicDirectory));
  app.use((error, req, res, _next) => {
    if (res.headersSent) return;
    if (error instanceof multer.MulterError) {
      const message = req.path === '/api/equipment/import'
        ? 'Upload one .xlsx workbook no larger than 10 MB.'
        : 'Upload one image no larger than 5 MB.';
      return res.status(400).json({ error: message });
    }
    if (error.statusCode === 400) return res.status(400).json({ error: error.message });
    console.error(error);
    return res.status(500).json({ error: 'The request could not be completed.' });
  });

    



  return app;
}
