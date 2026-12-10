import Database from 'better-sqlite3';

export function createDatabase(filename = process.env.DB_PATH || './data/av-inventory.sqlite') {
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS id_sequences (
      prefix TEXT PRIMARY KEY,
      value INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS equipment (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      created_at TEXT NOT NULL,
      serial_number TEXT NOT NULL DEFAULT '',
      asset_tag TEXT NOT NULL DEFAULT '',
      image_filename TEXT,
      source_category TEXT NOT NULL DEFAULT '',
      source_description TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      asset_type TEXT NOT NULL DEFAULT '',
      brand_model TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      assigned_to TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      purchase_date TEXT NOT NULL DEFAULT '',
      purchase_cost TEXT NOT NULL DEFAULT '',
      inventory_condition TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS categories (
      name TEXT PRIMARY KEY COLLATE NOCASE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      event_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      on_call_names TEXT NOT NULL DEFAULT '',
      on_call_count INTEGER NOT NULL DEFAULT 0,
      client_package TEXT NOT NULL DEFAULT '',
      function_room TEXT NOT NULL DEFAULT '',
      completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS event_items (
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      equipment_id TEXT NOT NULL REFERENCES equipment(id),
      added_at TEXT NOT NULL,
      PRIMARY KEY (event_id, equipment_id)
    );

    CREATE TABLE IF NOT EXISTS scans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      equipment_id TEXT NOT NULL REFERENCES equipment(id),
      phase TEXT NOT NULL CHECK (phase IN ('pre', 'post')),
      scanned_at TEXT NOT NULL,
      issue INTEGER NOT NULL DEFAULT 0 CHECK (issue IN (0, 1)),
      note TEXT NOT NULL DEFAULT '',
      condition TEXT CHECK (condition IS NULL OR condition IN ('Good', 'Needs repair', 'Faulty'))
    );

    CREATE INDEX IF NOT EXISTS scans_event_phase_item_time
      ON scans(event_id, phase, equipment_id, scanned_at DESC);

    CREATE TABLE IF NOT EXISTS repairs (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      equipment_id TEXT NOT NULL REFERENCES equipment(id),
      source_scan_id INTEGER REFERENCES scans(id) ON DELETE SET NULL,
      repaired_by TEXT NOT NULL,
      repaired_at TEXT NOT NULL,
      issue TEXT NOT NULL,
      work_performed TEXT NOT NULL,
      needs_attention INTEGER NOT NULL CHECK (needs_attention IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
      equipment_id TEXT REFERENCES equipment(id) ON DELETE SET NULL,
      user_id TEXT,
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS repairs_event_time
      ON repairs(event_id, repaired_at DESC);
    CREATE INDEX IF NOT EXISTS audit_event_time
      ON audit_log(event_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS events_completed_date
      ON events(completed, event_date DESC);
    CREATE INDEX IF NOT EXISTS events_completed_created
      ON events(completed, created_at DESC);
    CREATE INDEX IF NOT EXISTS event_items_equipment
      ON event_items(equipment_id);
    CREATE INDEX IF NOT EXISTS scans_equipment_event_phase
      ON scans(equipment_id, event_id, phase);
    CREATE INDEX IF NOT EXISTS repairs_equipment_event
      ON repairs(equipment_id, event_id);
  `);

  const equipmentColumns = new Set(db.pragma('table_info(equipment)').map((column) => column.name));
  for (const [column, definition] of [
    ['serial_number', "TEXT NOT NULL DEFAULT ''"],
    ['asset_tag', "TEXT NOT NULL DEFAULT ''"],
    ['image_filename', 'TEXT'],
    ['source_category', "TEXT NOT NULL DEFAULT ''"],
    ['source_description', "TEXT NOT NULL DEFAULT ''"],
    ['company', "TEXT NOT NULL DEFAULT ''"],
    ['asset_type', "TEXT NOT NULL DEFAULT ''"],
    ['brand_model', "TEXT NOT NULL DEFAULT ''"],
    ['department', "TEXT NOT NULL DEFAULT ''"],
    ['assigned_to', "TEXT NOT NULL DEFAULT ''"],
    ['location', "TEXT NOT NULL DEFAULT ''"],
    ['purchase_date', "TEXT NOT NULL DEFAULT ''"],
    ['purchase_cost', "TEXT NOT NULL DEFAULT ''"],
    ['inventory_condition', "TEXT NOT NULL DEFAULT ''"],
    ['status', "TEXT NOT NULL DEFAULT ''"]
  ]) {
    if (!equipmentColumns.has(column)) {
      db.exec(`ALTER TABLE equipment ADD COLUMN ${column} ${definition}`);
    }
  }

  const eventColumns = new Set(db.pragma('table_info(events)').map((column) => column.name));
  for (const [column, definition] of [
    ['on_call_names', "TEXT NOT NULL DEFAULT ''"],
    ['on_call_count', "INTEGER NOT NULL DEFAULT 0"],
    ['client_package', "TEXT NOT NULL DEFAULT ''"],
    ['function_room', "TEXT NOT NULL DEFAULT ''"],
    ['completed', "INTEGER NOT NULL DEFAULT 0"],
    ['completed_at', "TEXT"]
  ]) {
    if (!eventColumns.has(column)) {
      db.exec(`ALTER TABLE events ADD COLUMN ${column} ${definition}`);
    }
  }

  const scansColumns = new Set(db.pragma('table_info(scans)').map((column) => column.name));
  if (!scansColumns.has('idempotency_key')) {
    db.exec(`ALTER TABLE scans ADD COLUMN idempotency_key TEXT`);
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS equipment_serial_number_unique
      ON equipment(serial_number) WHERE serial_number <> '';
    CREATE UNIQUE INDEX IF NOT EXISTS equipment_asset_tag_unique
      ON equipment(asset_tag) WHERE asset_tag <> '';
    CREATE UNIQUE INDEX IF NOT EXISTS scans_idempotency_key
      ON scans(idempotency_key) WHERE idempotency_key IS NOT NULL;
    INSERT OR IGNORE INTO categories (name, created_at)
      SELECT category, MIN(created_at) FROM equipment
      WHERE TRIM(category) <> '' GROUP BY category COLLATE NOCASE;
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS scan_discrepancies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      equipment_id TEXT NOT NULL REFERENCES equipment(id),
      phase TEXT NOT NULL CHECK (phase IN ('pre', 'post')),
      detected_at TEXT NOT NULL,
      resolved_at TEXT,
      resolution_note TEXT NOT NULL DEFAULT '',
      resolved_by TEXT
    );
    CREATE INDEX IF NOT EXISTS scan_discrepancies_event_phase
      ON scan_discrepancies(event_id, phase, resolved_at);

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      acknowledged_at TEXT,
      acknowledged_by TEXT
    );
    CREATE INDEX IF NOT EXISTS alerts_event_created
      ON alerts(event_id, created_at DESC);
  `);
  return db;
}

export function categoryPrefix(category) {
  const words = category.trim().toUpperCase().match(/[A-Z0-9]+/g) || [];
  const prefix = words.length > 1
    ? words.map((word) => word[0]).join('').slice(0, 3)
    : (words[0] || 'EQP').slice(0, 3);
  return prefix.padEnd(3, 'X');
}

export function nextEquipmentId(db, category) {
  const prefix = categoryPrefix(category);
  const existing = db.prepare('SELECT value FROM id_sequences WHERE prefix = ?').get(prefix);
  const next = (existing?.value || 0) + 1;
  db.prepare(`
    INSERT INTO id_sequences (prefix, value) VALUES (?, ?)
    ON CONFLICT(prefix) DO UPDATE SET value = excluded.value
  `).run(prefix, next);
  return `${prefix}-${String(next).padStart(3, '0')}`;
}

export function closeDatabase(db) {
  if (db?.open) db.close();
}