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
      on_call_crew_id TEXT,
      client_package TEXT NOT NULL DEFAULT '',
      function_room TEXT NOT NULL DEFAULT '',
      completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
      completed_at TEXT,
      organizer TEXT NOT NULL DEFAULT '',
      av_lead TEXT NOT NULL DEFAULT '',
      setup_time TEXT NOT NULL DEFAULT '',
      event_start_time TEXT NOT NULL DEFAULT '',
      scan_personnel_id TEXT,
      event_end_time TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK (status IN ('DRAFT', 'UPCOMING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('USER', 'ADMIN', 'SUPER_ADMIN')),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS crew (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
    );
    CREATE TABLE IF NOT EXISTS event_crew (
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      crew_id TEXT NOT NULL REFERENCES crew(id) ON DELETE CASCADE,
      assigned_at TEXT NOT NULL,
      assigned_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      availability_override INTEGER NOT NULL DEFAULT 0 CHECK (availability_override IN (0, 1)),
      override_reason TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (event_id, crew_id)
    );

    CREATE TABLE IF NOT EXISTS crew_availability_rules (
      id TEXT PRIMARY KEY,
      crew_id TEXT NOT NULL REFERENCES crew(id) ON DELETE CASCADE,
      weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      effective_from TEXT NOT NULL DEFAULT '',
      effective_until TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS crew_availability_overrides (
      id TEXT PRIMARY KEY,
      crew_id TEXT NOT NULL REFERENCES crew(id) ON DELETE CASCADE,
      event_date TEXT NOT NULL,
      start_time TEXT NOT NULL DEFAULT '',
      end_time TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('AVAILABLE', 'UNAVAILABLE')),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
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
      condition TEXT CHECK (condition IS NULL OR condition IN ('Good', 'Needs repair', 'Faulty')),
      scanned_by_name TEXT NOT NULL DEFAULT ''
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

    CREATE TABLE IF NOT EXISTS inventory_discrepancies (
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      equipment_id TEXT NOT NULL REFERENCES equipment(id),
      detected_at TEXT NOT NULL,
      resolution TEXT NOT NULL DEFAULT 'OPEN' CHECK (resolution IN ('OPEN', 'CONFIRMED_LOST', 'RETURNED_LATE', 'DATA_ENTRY_ERROR', 'OTHER')),
      resolution_note TEXT NOT NULL DEFAULT '',
      resolved_by_user_id TEXT,
      resolved_by_name TEXT NOT NULL DEFAULT '',
      resolved_at TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (event_id, equipment_id)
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

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      read_at TEXT
    );

    CREATE INDEX IF NOT EXISTS repairs_event_time
      ON repairs(event_id, repaired_at DESC);
    CREATE INDEX IF NOT EXISTS inventory_discrepancies_queue
      ON inventory_discrepancies(resolution, detected_at DESC);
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
  for (const [column, definition] of [
    ['organizer', "TEXT NOT NULL DEFAULT ''"], ['av_lead', "TEXT NOT NULL DEFAULT ''"],
    ['setup_time', "TEXT NOT NULL DEFAULT ''"], ['event_start_time', "TEXT NOT NULL DEFAULT ''"],
    ['scan_personnel_id', 'TEXT'], ['on_call_crew_id', 'TEXT'],
    ['event_end_time', "TEXT NOT NULL DEFAULT ''"], ['status', "TEXT NOT NULL DEFAULT 'UPCOMING'"]
  ]) {
    if (!eventColumns.has(column)) db.exec(`ALTER TABLE events ADD COLUMN ${column} ${definition}`);
  }
  const crewColumns = new Set(db.pragma('table_info(crew)').map((column) => column.name));
  if (!crewColumns.has('user_id')) db.exec('ALTER TABLE crew ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE SET NULL');
  if (!crewColumns.has('active')) db.exec('ALTER TABLE crew ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  const eventCrewColumns = new Set(db.pragma('table_info(event_crew)').map((column) => column.name));
  if (!eventCrewColumns.has('assigned_by_user_id')) db.exec('ALTER TABLE event_crew ADD COLUMN assigned_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL');
  if (!eventCrewColumns.has('availability_override')) db.exec('ALTER TABLE event_crew ADD COLUMN availability_override INTEGER NOT NULL DEFAULT 0 CHECK (availability_override IN (0, 1))');
  if (!eventCrewColumns.has('override_reason')) db.exec("ALTER TABLE event_crew ADD COLUMN override_reason TEXT NOT NULL DEFAULT ''");
  db.exec(`
    UPDATE events SET status = 'COMPLETED' WHERE completed = 1 AND status <> 'CANCELLED';
    INSERT OR IGNORE INTO event_crew (event_id, crew_id, assigned_at)
      SELECT events.id, events.on_call_crew_id, events.created_at
      FROM events JOIN crew ON crew.id = events.on_call_crew_id
      WHERE events.on_call_crew_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS event_crew_member ON event_crew(crew_id, event_id);
    CREATE INDEX IF NOT EXISTS crew_availability_weekly ON crew_availability_rules(crew_id, weekday, effective_from, effective_until);
    CREATE INDEX IF NOT EXISTS crew_availability_date ON crew_availability_overrides(crew_id, event_date, start_time, end_time);
  `);

  const scansColumns = new Set(db.pragma('table_info(scans)').map((column) => column.name));
  if (!scansColumns.has('idempotency_key')) {
    db.exec(`ALTER TABLE scans ADD COLUMN idempotency_key TEXT`);
  }
  if (!scansColumns.has('scanned_by_user_id')) db.exec('ALTER TABLE scans ADD COLUMN scanned_by_user_id TEXT');
  if (!scansColumns.has('scanned_by_name')) db.exec("ALTER TABLE scans ADD COLUMN scanned_by_name TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS crew_user_id_unique ON crew(user_id) WHERE user_id IS NOT NULL');

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS equipment_serial_number_unique
      ON equipment(serial_number) WHERE serial_number <> '';
    CREATE UNIQUE INDEX IF NOT EXISTS equipment_asset_tag_unique
      ON equipment(asset_tag) WHERE asset_tag <> '';
    CREATE UNIQUE INDEX IF NOT EXISTS scans_idempotency_key
      ON scans(idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS events_status_date ON events(status, event_date);
    CREATE INDEX IF NOT EXISTS notifications_user_unread ON notifications(user_id, read_at, created_at DESC);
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
