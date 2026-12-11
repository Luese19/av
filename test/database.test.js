import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, test } from 'node:test';
import Database from 'better-sqlite3';
import { closeDatabase, createDatabase, categoryPrefix, nextEquipmentId } from '../src/database.js';

const databases = [];

afterEach(() => {
  for (const db of databases.splice(0)) closeDatabase(db);
});

function memoryDatabase() {
  const db = createDatabase(':memory:');
  databases.push(db);
  return db;
}

test('equipment IDs use a stable category prefix and increment per prefix', () => {
  const db = memoryDatabase();
  assert.equal(categoryPrefix('Audio'), 'AUD');
  assert.equal(categoryPrefix('Lighting and Video'), 'LAV');
  assert.equal(nextEquipmentId(db, 'Audio'), 'AUD-001');
  assert.equal(nextEquipmentId(db, 'Audio'), 'AUD-002');
  assert.equal(nextEquipmentId(db, 'Lighting'), 'LIG-001');
});

test('schema keeps repeated scans as separate timestamped records', () => {
  const db = memoryDatabase();
  db.prepare('INSERT INTO equipment (id, name, category, created_at) VALUES (?, ?, ?, ?)')
    .run('AUD-001', 'Wireless mic', 'Audio', new Date().toISOString());
  db.prepare('INSERT INTO events (id, name, event_date, created_at) VALUES (?, ?, ?, ?)')
    .run('event-1', 'Show', '2026-12-05', new Date().toISOString());
  const insertScan = db.prepare(`
    INSERT INTO scans (event_id, equipment_id, phase, scanned_at)
    VALUES (?, ?, ?, ?)
  `);
  insertScan.run('event-1', 'AUD-001', 'pre', '2026-12-05T08:00:00.000Z');
  insertScan.run('event-1', 'AUD-001', 'pre', '2026-12-05T08:05:00.000Z');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM scans').get().count, 2);
});

test('database migration preserves existing equipment and seeds categories', () => {
  const directory = mkdtempSync(join(tmpdir(), 'av-inventory-migration-'));
  const filename = join(directory, 'legacy.sqlite');
  const legacyDb = new Database(filename);
  legacyDb.exec(`
    CREATE TABLE equipment (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      created_at TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO equipment (id, name, category, created_at)
    VALUES ('AUD-099', 'Legacy microphone', 'Audio', '2026-01-01T00:00:00.000Z');
  `);
  legacyDb.close();

  const db = createDatabase(filename);
  try {
    const equipment = db.prepare('SELECT * FROM equipment WHERE id = ?').get('AUD-099');
    assert.equal(equipment.name, 'Legacy microphone');
    assert.equal(equipment.serial_number, '');
    assert.equal(equipment.asset_tag, '');
    assert.equal(equipment.image_filename, null);
    assert.equal(db.prepare('SELECT name FROM categories WHERE name = ?').get('Audio').name, 'Audio');
  } finally {
    closeDatabase(db);
    rmSync(directory, { recursive: true, force: true });
  }
});
