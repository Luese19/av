import { randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import express from 'express';
import cookieSession from 'cookie-session';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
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

function eventChecklist(db, eventId) {
  return db.prepare(`
    SELECT equipment.id, equipment.name, equipment.category,
      pre.id AS pre_scan_id, pre.scanned_at AS pre_scanned_at,
      pre.issue AS pre_issue, pre.note AS pre_note,
      post.id AS post_scan_id, post.scanned_at AS post_scanned_at,
      post.issue AS post_issue, post.note AS post_note,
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

function reconcileEventScans(db, eventId, phase) {
  const expected = db.prepare('SELECT equipment_id FROM event_items WHERE event_id = ?').all(eventId).map((r) => r.equipment_id);
  const scanned = new Set(db.prepare('SELECT DISTINCT equipment_id FROM scans WHERE event_id = ? AND phase = ?').all(eventId, phase).map((r) => r.equipment_id));
  const missing = expected.filter((id) => !scanned.has(id));
  const tx = db.transaction(() => {
    const insert = db.prepare('INSERT INTO scan_discrepancies (event_id, equipment_id, phase, detected_at) VALUES (?, ?, ?, ?)');
    const now = new Date().toISOString();
    for (const id of missing) {
      const existing = db.prepare(`SELECT 1 FROM scan_discrepancies WHERE event_id=? AND equipment_id=? AND phase=? AND resolved_at IS NULL`).get(eventId, id, phase);
      if (!existing) insert.run(eventId, id, phase, now);
    }
    db.prepare(`
      UPDATE scan_discrepancies SET resolved_at=?, resolution_note='auto-resolved on scan'
      WHERE event_id=? AND phase=? AND resolved_at IS NULL
        AND equipment_id IN (SELECT equipment_id FROM scans WHERE event_id=? AND phase=?)
    `).run(now, eventId, phase, eventId, phase);
  });
  tx();
  return missing;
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

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/session', (req, res) => res.json({ authenticated: Boolean(req.session?.authenticated) }));
  app.post('/api/login', (req, res) => {
    if (!safeEqual(req.body?.password || '', password)) {
      return res.status(401).json({ error: 'Incorrect password.' });
    }
    req.session = { authenticated: true };
    return res.json({ authenticated: true });
  });
  app.post('/api/logout', (req, res) => {
    req.session = null;
    res.clearCookie('av.session');
    res.json({ authenticated: false });
  });

  const requireAuthenticated = (req, res, next) => {
    if (!req.session?.authenticated) return res.status(401).json({ error: 'Please sign in.' });
    next();
  };
  app.use('/api', requireAuthenticated);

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
    res.json({ equipment: rows.map((item) => ({ ...item, archived: Boolean(item.archived) })), total, limit, offset, hasMore: offset + limit < total });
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
    const completed = req.query?.completed === '1' ? 1 : 0;
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Number(req.query.offset) || 0;
    const events = db.prepare(`
      SELECT 
        events.*,
        COUNT(DISTINCT event_items.equipment_id) AS kit_count,
        COUNT(DISTINCT CASE WHEN scans.phase = 'pre' THEN scans.equipment_id END) AS pre_count,
        COUNT(DISTINCT CASE WHEN scans.phase = 'post' THEN scans.equipment_id END) AS post_count
      FROM events
      LEFT JOIN event_items ON event_items.event_id = events.id
      LEFT JOIN scans ON scans.event_id = events.id
      WHERE events.completed = ?
      GROUP BY events.id
      ORDER BY events.event_date DESC, events.created_at DESC
      LIMIT ? OFFSET ?
    `).all(completed, limit, offset);
    const total = db.prepare('SELECT COUNT(*) AS c FROM events WHERE completed = ?').get(completed).c;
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
    const event = { id: randomUUID(), name, event_date: eventDate, created_at: new Date().toISOString(), on_call_names: onCallNames, on_call_count: onCallCount, client_package: clientPackage, function_room: functionRoom };
    db.prepare('INSERT INTO events (id, name, event_date, created_at, on_call_names, on_call_count, client_package, function_room) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(event.id, event.name, event.event_date, event.created_at, event.on_call_names, event.on_call_count, event.client_package, event.function_room);
    res.status(201).json(event);
  });

  app.put('/api/events/:id', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const name = cleanText(req.body?.name, 160) || event.name;
    const eventDate = cleanText(req.body?.date, 10) || event.event_date;
    const onCallNames = cleanText(req.body?.onCallNames, 500);
    const onCallCount = Number.isFinite(Number(req.body?.onCallCount)) ? Math.max(0, Math.floor(Number(req.body.onCallCount))) : event.on_call_count;
    const clientPackage = cleanText(req.body?.clientPackage, 160);
    const functionRoom = cleanText(req.body?.functionRoom, 160);
    db.prepare('UPDATE events SET name=?, event_date=?, on_call_names=?, on_call_count=?, client_package=?, function_room=? WHERE id=?')
      .run(name, eventDate, onCallNames, onCallCount, clientPackage, functionRoom, event.id);
    res.json({ ...event, name, event_date: eventDate, on_call_names: onCallNames, on_call_count: onCallCount, client_package: clientPackage, function_room: functionRoom });
  });
  app.post('/api/events/:id/complete', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const now = new Date().toISOString();
    db.prepare('UPDATE events SET completed = 1, completed_at = ? WHERE id = ?').run(now, event.id);
    res.json({ ok: true });
  });
  app.get('/api/events/:id', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const scans = db.prepare(`
      SELECT scans.*, equipment.name AS equipment_name, equipment.category AS equipment_category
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
      const markInUse = db.prepare("UPDATE equipment SET status = 'In Use' WHERE id = ?");
      let added = 0;
      for (const id of ids) { added += add.run(event.id, id, new Date().toISOString()).changes; markInUse.run(id); }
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

    const existingScan = db.prepare(`
      SELECT * FROM scans
      WHERE event_id = ? AND equipment_id = ? AND phase = ?
      ORDER BY id DESC LIMIT 1
    `).get(event.id, equipmentId, phase);
    if (existingScan) {
      db.prepare('INSERT INTO audit_log (event_id, equipment_id, action, details, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(event.id, equipmentId, 'duplicate_scan_attempt', JSON.stringify({ phase }), new Date().toISOString());
      return res.status(200).json({
        id: existingScan.id,
        event_id: existingScan.event_id,
        equipment_id: existingScan.equipment_id,
        phase: existingScan.phase,
        scanned_at: existingScan.scanned_at,
        issue: Boolean(existingScan.issue),
        note: existingScan.note,
        condition: existingScan.condition
      });
    }
    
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
      db.prepare("UPDATE equipment SET status = 'In Use' WHERE id = ?").run(equipmentId);
      return db.prepare(`
        INSERT INTO scans (event_id, equipment_id, phase, scanned_at, issue, note, condition, idempotency_key)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(event.id, equipmentId, phase, scannedAt, issue ? 1 : 0, note, phase === 'post' ? condition : null, idempotencyKey || null);
    });
    const result = addScan();
    const kitCount = db.prepare('SELECT COUNT(*) AS c FROM event_items WHERE event_id = ?').get(event.id).c;
    const postCount = db.prepare('SELECT COUNT(DISTINCT equipment_id) AS c FROM scans WHERE event_id = ? AND phase = ?').get(event.id, 'post').c;
    if (kitCount > 0 && phase === 'post' && postCount >= kitCount) {
      db.prepare('UPDATE events SET completed = 1, completed_at = ? WHERE id = ?').run(new Date().toISOString(), event.id);
    }
    const missing = reconcileEventScans(db, event.id, phase);
    if (missing.length) {
      db.prepare(`INSERT INTO alerts (event_id, type, severity, message, created_at) VALUES (?, ?, ?, ?, ?)`)
        .run(event.id, `missing_${phase}_scan`, 'warning', `Missing ${phase}-scans: ${missing.join(', ')}`, new Date().toISOString());
    }
    // Audit log
    db.prepare('INSERT INTO audit_log (event_id, equipment_id, action, details, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(event.id, equipmentId, 'scan', JSON.stringify({ phase, issue, note, condition: phase === 'post' ? condition : null }), new Date().toISOString());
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

  app.get('/api/events/:id/discrepancies', (req, res) => {
    const event = requireEvent(db, req.params.id, res);
    if (!event) return;
    const rows = db.prepare(`
      SELECT sd.*, e.name AS equipment_name
      FROM scan_discrepancies sd JOIN equipment e ON e.id = sd.equipment_id
      WHERE sd.event_id = ? AND sd.resolved_at IS NULL
      ORDER BY sd.phase, sd.detected_at
    `).all(event.id);
    res.json({ discrepancies: rows });
  });

  app.post('/api/events/:id/discrepancies/:discrepancyId/resolve', (req, res) => {
    const note = cleanText(req.body?.note, 500);
    const result = db.prepare(`
      UPDATE scan_discrepancies SET resolved_at=?, resolution_note=?, resolved_by=?
      WHERE id=? AND event_id=?
    `).run(new Date().toISOString(), note, 'admin', req.params.discrepancyId, req.params.id);
    if (!result.changes) return res.status(404).json({ error: 'Discrepancy not found.' });
    res.json({ resolved: true });
  });

  app.get('/api/alerts', (_req, res) => {
    const rows = db.prepare(`SELECT * FROM alerts WHERE acknowledged_at IS NULL ORDER BY created_at DESC LIMIT 100`).all();
    res.json({ alerts: rows });
  });

  app.post('/api/alerts/:id/acknowledge', (req, res) => {
    const result = db.prepare(`UPDATE alerts SET acknowledged_at=?, acknowledged_by=? WHERE id=?`)
      .run(new Date().toISOString(), 'admin', req.params.id);
    if (!result.changes) return res.status(404).json({ error: 'Alert not found.' });
    res.json({ acknowledged: true });
  });

  app.post('/api/equipment/import', imageUpload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'Excel file is required.' });
      const { rows, errors } = await parseEquipmentWorkbook(req.file.buffer);
      const createdAt = new Date().toISOString();
      const imported = [];
      const skipped = [];
      const insert = db.prepare(`
        INSERT INTO equipment (id, name, category, created_at, serial_number, asset_tag, company, asset_type, brand_model, department, assigned_to, inventory_condition, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const createMany = db.transaction(() => {
        for (const row of rows) {
          try {
            const id = nextEquipmentId(db, row.category);
            insert.run(id, row.name, row.category, createdAt, row.serialNumber || '', row.assetTag || '', row.company || '', row.assetType || '', row.brandModel || '', row.department || '', row.assignedTo || '', row.inventoryCondition || '', row.status || '');
            db.prepare('INSERT OR IGNORE INTO categories (name, created_at) VALUES (?, ?)').run(row.category, createdAt);
            imported.push({ id, name: row.name });
          } catch (error) {
            if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
              skipped.push({ name: row.name, reason: 'Duplicate serial number or asset tag.' });
            } else {
              throw error;
            }
          }
        }
      });
      createMany();
      res.json({ imported: imported.length, skipped: skipped.length + errors.length, errors: [...errors, ...skipped], firstId: imported[0]?.id });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/api/qr/gallery', (req, res) => {
    const search = cleanText(req.query.search, 100);
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const offset = Number(req.query.offset) || 0;
    const rows = db.prepare(`
      SELECT id, name, category, image_filename
      FROM equipment
      WHERE archived = 0
        AND (? = '' OR id LIKE '%' || ? || '%' OR name LIKE '%' || ? || '%' OR category LIKE '%' || ? || '%')
      ORDER BY category, name, id
      LIMIT ? OFFSET ?
    `).all(search, search, search, search, limit, offset);
    const total = db.prepare(`
      SELECT COUNT(*) AS c FROM equipment
      WHERE archived = 0
        AND (? = '' OR id LIKE '%' || ? || '%' OR name LIKE '%' || ? || '%' OR category LIKE '%' || ? || '%')
    `).get(search, search, search, search).c;
    res.json({ qrGallery: rows, total, limit, offset, hasMore: offset + limit < total });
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