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
  limits: { fileSize: 5 * 1024 * 1024, files: 1 }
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
  const candidates = db.prepare(`
    SELECT e.id, e.name, e.setup_time, e.event_start_time, e.event_end_time,
      ec.crew_id, c.name AS crew_name
    FROM events e
    JOIN event_crew ec ON ec.event_id = e.id
    JOIN crew c ON c.id = ec.crew_id
    WHERE e.event_date = ? AND e.status NOT IN ('CANCELLED', 'COMPLETED') AND e.id <> COALESCE(?, '')
      AND ec.crew_id IN (${crewIds.map(() => '?').join(',')})
  `).all(date, excludeEventId, ...crewIds);
  return candidates.filter(row => {
    const otherStart = timeInMinutes(row.setup_time, row.event_start_time);
    const otherEnd = timeInMinutes(row.event_end_time, row.event_start_time);
    return otherStart != null && otherEnd != null && start < otherEnd && otherStart < end;
  });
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
  if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
    const username = cleanText(process.env.SUPER_ADMIN_USERNAME || 'admin', 80).toLowerCase();
    db.prepare('INSERT INTO users (id, username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), username, 'Super Admin', hashPassword(password), 'SUPER_ADMIN', new Date().toISOString());
  }

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/session', (req, res) => {
    const current = req.session?.userId ? db.prepare('SELECT id, username, display_name, role FROM users WHERE id = ? AND active = 1').get(req.session.userId) : null;
    const user = current ? { id: current.id, username: current.username, displayName: current.display_name, role: current.role } : null;
    if (!current) req.session = null;
    else req.session.user = user;
    res.json({ authenticated: Boolean(user), user });
  });
  app.post('/api/login', (req, res) => {
    const username = cleanText(req.body?.username || (req.body?.password ? 'admin' : ''), 80);
    const user = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username);
    if (!user || !verifyPassword(req.body?.password || '', user.password_hash)) return res.status(401).json({ error: 'Incorrect username or password.' });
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
    if (event.completed || event.status === 'CANCELLED') return res.status(409).json({ error: 'Completed or cancelled events are read-only.' });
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
    const notifications = db.prepare('SELECT id, event_id, type, message, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(req.session.userId);
    res.json({ notifications, unreadCount: notifications.filter(item => !item.read_at).length });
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
    const active = req.body?.active === undefined ? user.active : (req.body?.active === false || req.body?.active === 0 ? 0 : 1);
    if (!['USER', 'ADMIN', 'SUPER_ADMIN'].includes(role)) return res.status(400).json({ error: 'Select a valid role.' });
    if (user.id === req.session.userId && (!active || role !== 'SUPER_ADMIN')) return res.status(400).json({ error: 'You cannot deactivate or demote your own account.' });
    db.prepare('UPDATE users SET role = ?, active = ? WHERE id = ?').run(role, active, user.id);
    if (req.body?.password) {
      if (String(req.body.password).length < 12) return res.status(400).json({ error: 'Password must be at least 12 characters.' });
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(req.body.password), user.id);
    }
    res.json({ ok: true });
  });
  app.delete('/api/admin/users/:id', requireRole('SUPER_ADMIN'), (req, res) => {
    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    if (user.id === req.session.userId) return res.status(400).json({ error: 'You cannot delete your own account.' });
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
    let photoFilename;
    try {
      photoFilename = await saveEquipmentImage(req.file, uploadDirectory);
      const crewMember = { id: randomUUID(), name, role: cleanText(req.body?.role, 80), phone: cleanText(req.body?.phone, 40), photo_url: photoFilename || '', created_at: new Date().toISOString(), active: 1 };
      db.prepare('INSERT INTO crew (id, name, role, phone, photo_url, created_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)').run(crewMember.id, crewMember.name, crewMember.role, crewMember.phone, crewMember.photo_url, crewMember.created_at);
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
    if (!name) return res.status(400).json({ error: 'Crew member name is required.' });
    let photoFilename;
    try {
      photoFilename = await saveEquipmentImage(req.file, uploadDirectory);
      const storedPhoto = photoFilename || (req.body?.removePhoto === 'true' ? '' : existing.photo_url);
      db.prepare('UPDATE crew SET name = ?, role = ?, phone = ?, photo_url = ?, active = ? WHERE id = ?').run(name, role, phone, storedPhoto, active, existing.id);
      if (storedPhoto !== existing.photo_url) await removeUnusedCrewPhoto(db, uploadDirectory, existing.photo_url);
      res.json({ ...existing, name, role, phone, photo_url: storedPhoto, active });
    } catch (error) {
      if (photoFilename) await removeUnusedCrewPhoto(db, uploadDirectory, photoFilename).catch(() => {});
      next(error);
    }
  });
  app.delete('/api/admin/crew/:id', requireRole('SUPER_ADMIN'), (req, res) => {
    res.json({ deactivated: db.prepare('UPDATE crew SET active = 0 WHERE id = ?').run(req.params.id).changes > 0 });
  });

  app.use('/api', (req, res, next) => {
    const role = req.session.user.role;
    if (role === 'SUPER_ADMIN') return next();
    if (req.method !== 'GET' && !(req.method === 'POST' && /^\/notifications\/[^/]+\/read$/.test(req.path)) && !(role === 'ADMIN' && req.method === 'POST' && /^\/events\/[^/]+\/scans$/.test(req.path)) && !(role === 'ADMIN' && req.method === 'DELETE' && /^\/events\/[^/]+\/scans\/latest$/.test(req.path))) return res.status(403).json({ error: 'This action requires Super Admin access.' });
    if (['/reports/attention.csv', '/equipment/export.csv'].includes(req.path) || req.path.endsWith('.csv') || req.path.startsWith('/admin/')) return res.status(403).json({ error: 'This function requires Super Admin access.' });
    if (role === 'ADMIN' && req.method === 'GET' && !req.path.startsWith('/events') && req.path !== '/notifications' && req.path !== '/dashboard/summary') return res.status(403).json({ error: 'This page is not available for Admin accounts.' });
    if ((role === 'USER') && (req.method === 'GET') && (req.path.startsWith('/qr/') && req.path !== '/qr/gallery' || req.path === '/alerts' || req.path.startsWith('/equipment/') && req.path.endsWith('/history'))) return res.status(403).json({ error: 'This function is not available for your role.' });
    if (role === 'ADMIN' && req.method === 'POST' && /^\/events\/[^/]+\/scans$/.test(req.path)) return requireAssignedEvent(req, res, next);
    if (role === 'ADMIN' && req.method === 'DELETE' && /^\/events\/[^/]+\/scans\/latest$/.test(req.path)) return requireAssignedEvent(req, res, next);
    next();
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
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Number(req.query.offset) || 0;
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
      WHERE (? = 1 OR archived = 0)
        AND (? = '' OR id LIKE '%' || ? || '%' OR name LIKE '%' || ? || '%' OR category LIKE '%' || ? || '%')
      GROUP BY equipment.id
      ORDER BY category, name, id
      LIMIT ? OFFSET ?
    `).all(includeArchived ? 1 : 0, search, search, search, search, limit, offset);
    const total = db.prepare(`
      SELECT COUNT(*) AS c FROM equipment
      WHERE (? = 1 OR archived = 0)
        AND (? = '' OR id LIKE '%' || ? || '%' OR name LIKE '%' || ? || '%' OR category LIKE '%' || ? || '%')
    `).get(includeArchived ? 1 : 0, search, search, search, search).c;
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
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Number(req.query.offset) || 0;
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
    if (dateFrom) { clauses.push('events.event_date >= ?'); params.push(dateFrom); }
    if (dateTo) { clauses.push('events.event_date <= ?'); params.push(dateTo); }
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
    const onCallCrewIds = [...new Set(requestedCrewIds.map(id => cleanText(id, 80)).filter(Boolean))];
    if (scanPersonnelId && !db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'ADMIN' AND active = 1").get(scanPersonnelId)) return res.status(400).json({ error: 'Equipment Scan Personnel must be an active Admin.' });
    if (!validCrewIds(db, onCallCrewIds, event.id)) return res.status(400).json({ error: 'One or more selected crew members are inactive or unavailable.' });
    const scheduleStart = timeInMinutes(setupTime, eventStartTime);
    const eventStartMinutes = timeInMinutes(eventStartTime);
    const scheduleEnd = timeInMinutes(eventEndTime, eventStartTime);
    if ((setupTime && scheduleStart == null) || (eventStartTime && eventStartMinutes == null) || (eventEndTime && scheduleEnd == null) || (scheduleStart != null && eventStartMinutes != null && scheduleStart > eventStartMinutes) || (eventStartMinutes != null && scheduleEnd != null && scheduleEnd <= eventStartMinutes)) return res.status(400).json({ error: 'Set valid event times in setup, start, and end order.' });
    if (!['COMPLETED', 'CANCELLED'].includes(event.status)) {
      const conflicts = crewSchedulingConflicts(db, { date: eventDate, start: scheduleStart, end: scheduleEnd, crewIds: onCallCrewIds, excludeEventId: event.id });
      if (conflicts.length) return res.status(409).json({ error: `Crew scheduling conflict: ${conflicts.map(item => `${item.crew_name} is assigned to ${item.name}`).join('; ')}.` });
    }
    const updateEvent = db.transaction(() => {
      db.prepare('UPDATE events SET name=?, event_date=?, on_call_names=?, on_call_count=?, on_call_crew_id=NULL, client_package=?, function_room=?, organizer=?, av_lead=?, setup_time=?, event_start_time=?, event_end_time=?, scan_personnel_id=? WHERE id=?')
        .run(name, eventDate, onCallNames, onCallCount, clientPackage, functionRoom, organizer, avLead, setupTime, eventStartTime, eventEndTime, scanPersonnelId, event.id);
      db.prepare('DELETE FROM event_crew WHERE event_id = ?').run(event.id);
      const assignCrew = db.prepare('INSERT INTO event_crew (event_id, crew_id, assigned_at) VALUES (?, ?, ?)');
      for (const crewId of onCallCrewIds) assignCrew.run(event.id, crewId, new Date().toISOString());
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
    event.on_call_crew = db.prepare('SELECT crew.id, crew.name, crew.role, crew.photo_url FROM event_crew JOIN crew ON crew.id = event_crew.crew_id WHERE event_crew.event_id = ? ORDER BY crew.name COLLATE NOCASE').all(event.id);
    const scans = db.prepare(`
      SELECT scans.*, equipment.name AS equipment_name, equipment.category AS equipment_category,
        COALESCE(NULLIF(scans.scanned_by_name, ''), (SELECT display_name FROM users WHERE id = scans.scanned_by_user_id)) AS scanned_by
      FROM scans JOIN equipment ON equipment.id = scans.equipment_id
      WHERE scans.event_id = ? ORDER BY scans.id DESC
    `).all(event.id);
    res.json({ event, kit: eventChecklist(db, event.id), scans, repairs: eventRepairs(db, event.id) });
  });

  app.post('/api/events/:id/kit', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const { mode } = req.body || {};
    let ids = [];
    if (mode === 'all') {
      ids = db.prepare('SELECT id FROM equipment WHERE archived = 0').all().map((row) => row.id);
    } else if (mode === 'categories' && Array.isArray(req.body.categories)) {
      const categories = req.body.categories.map((value) => cleanText(value, 80)).filter(Boolean);
      if (categories.length) {
        ids = db.prepare(`SELECT id FROM equipment WHERE archived = 0 AND category IN (${categories.map(() => '?').join(',')})`)
          .all(...categories).map((row) => row.id);
      }
    } else if (mode === 'ids' && Array.isArray(req.body.ids)) {
      ids = [...new Set(req.body.ids.map((value) => cleanText(value, 32)).filter(Boolean))];
      const found = ids.length ? db.prepare(`SELECT id FROM equipment WHERE archived = 0 AND id IN (${ids.map(() => '?').join(',')})`)
        .all(...ids).map((row) => row.id) : [];
      if (found.length !== ids.length) return res.status(400).json({ error: 'One or more equipment IDs are invalid or archived.' });
    } else if (mode === 'copy' && cleanText(req.body.sourceEventId, 80)) {
      ids = db.prepare('SELECT equipment_id AS id FROM event_items WHERE event_id = ?')
        .all(req.body.sourceEventId).map((row) => row.id);
      if (!getEvent(db, req.body.sourceEventId)) return res.status(404).json({ error: 'Source event not found.' });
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
    const idempotencyKey = req.headers['idempotency-key'] || req.body?.idempotencyKey;
    if (!equipmentId || !['pre', 'post'].includes(phase) || typeof issue !== 'boolean' ||
      (phase === 'post' && !conditions.has(condition)) || (condition && !conditions.has(condition))) {
      return res.status(400).json({ error: 'A valid equipment ID, phase, and condition are required.' });
    }
    const equipment = db.prepare('SELECT id FROM equipment WHERE id = ? AND archived = 0').get(equipmentId);
    if (!equipment) return res.status(404).json({ error: 'Equipment ID not found in the register.' });
    
    // Check for existing scan with same idempotency key
    if (idempotencyKey) {
      const existing = db.prepare('SELECT * FROM scans WHERE idempotency_key = ?').get(idempotencyKey);
      if (existing) {
        return res.status(201).json({
          id: existing.id,
          event_id: existing.event_id,
          equipment_id: existing.equipment_id,
          phase: existing.phase,
          scanned_at: existing.scanned_at,
          issue: Boolean(existing.issue),
          note: existing.note,
          condition: existing.condition
        });
      }
    }
    
    const scannedAt = new Date().toISOString();
    const addScan = db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO event_items (event_id, equipment_id, added_at) VALUES (?, ?, ?)')
        .run(event.id, equipmentId, scannedAt);
      return db.prepare(`
        INSERT INTO scans (event_id, equipment_id, phase, scanned_at, issue, note, condition, idempotency_key, scanned_by_user_id, scanned_by_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(event.id, equipmentId, phase, scannedAt, issue ? 1 : 0, note, phase === 'post' ? condition : null, idempotencyKey || null, req.session.userId, req.session.user.displayName);
    });
    const result = addScan();
    if (phase === 'pre' && ['UPCOMING', 'DRAFT'].includes(event.status)) db.prepare("UPDATE events SET status = 'IN_PROGRESS' WHERE id = ?").run(event.id);
    const kitCount = db.prepare('SELECT COUNT(*) AS c FROM event_items WHERE event_id = ?').get(event.id).c;
    const postCount = db.prepare('SELECT COUNT(DISTINCT equipment_id) AS c FROM scans WHERE event_id = ? AND phase = ?').get(event.id, 'post').c;
    if (kitCount > 0 && phase === 'post' && postCount >= kitCount) {
      db.prepare("UPDATE events SET completed = 1, completed_at = ?, status = 'COMPLETED' WHERE id = ?").run(new Date().toISOString(), event.id);
    }
    // Audit log
    db.prepare('INSERT INTO audit_log (event_id, equipment_id, user_id, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(event.id, equipmentId, req.session.userId, 'scan', JSON.stringify({ phase, issue, note, condition: phase === 'post' ? condition : null }), new Date().toISOString());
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
    db.prepare('DELETE FROM scans WHERE id = ?').run(scan.id);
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
    db.prepare('INSERT INTO audit_log (event_id, equipment_id, action, details, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(event.id, equipmentId, 'repair', JSON.stringify({ source_scan_id: sourceScanId, repaired_by: repairedBy, issue, work_performed: workPerformed, needs_attention: needsAttention }), new Date().toISOString());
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

  app.get('/api/admin/integrity', requireAuthenticated, (req, res) => {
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
  app.use((error, _req, res, _next) => {
    if (res.headersSent) return;
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ error: 'Upload one image no larger than 5 MB.' });
    }
    if (error.statusCode === 400) return res.status(400).json({ error: error.message });
    console.error(error);
    return res.status(500).json({ error: 'The request could not be completed.' });
  });
  return app;
}
