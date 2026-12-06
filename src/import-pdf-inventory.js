import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { createDatabase, nextEquipmentId } from './database.js';
import { getPdfInventoryRows } from './pdf-inventory-data.js';

const mode = process.argv[2];
const rows = getPdfInventoryRows();
const assetTags = rows.map((row) => row.assetTag);
const serials = rows.map((row) => row.serialNumber).filter(Boolean);

if (!['--dry-run', '--replace'].includes(mode)) {
  console.error('Usage: npm run import:pdf -- --dry-run|--replace');
  process.exit(2);
}
if (rows.length !== 194 || new Set(assetTags).size !== rows.length || new Set(serials).size !== serials.length) {
  throw new Error('PDF inventory validation failed: row count or identifiers are not unique.');
}

const categories = [...new Set(rows.map((row) => row.category))].sort();
console.log(JSON.stringify({
  mode,
  records: rows.length,
  firstAssetTag: assetTags[0],
  lastAssetTag: assetTags.at(-1),
  categories: categories.length,
  blankSourceCategory: rows.filter((row) => !row.sourceCategory).map((row) => row.assetTag),
  repairStatus: rows.filter((row) => row.status !== 'In Use').map((row) => ({ assetTag: row.assetTag, status: row.status }))
}, null, 2));

if (mode === '--dry-run') process.exit(0);

const databasePath = resolve(process.env.DB_PATH || './data/av-inventory.sqlite');
mkdirSync(dirname(databasePath), { recursive: true });
let backupPath = null;
if (existsSync(databasePath)) {
  const timestamp = new Date().toISOString().replaceAll(':', '-');
  backupPath = databasePath.replace(/\.sqlite$/i, `.before-pdf-import-${timestamp}.sqlite`);
  const backup = new Database(databasePath);
  try {
    await backup.backup(backupPath);
  } finally {
    backup.close();
  }
  console.log(`Backup created: ${backupPath}`);
}

const db = createDatabase(databasePath);
try {
  const importRows = db.transaction(() => {
    db.prepare('DELETE FROM repairs').run();
    db.prepare('DELETE FROM scans').run();
    db.prepare('DELETE FROM event_items').run();
    db.prepare('DELETE FROM events').run();
    db.prepare('DELETE FROM equipment').run();
    db.prepare('DELETE FROM categories').run();
    db.prepare('DELETE FROM id_sequences').run();

    const now = new Date().toISOString();
    const addCategory = db.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)');
    for (const category of categories) addCategory.run(category, now);

    const insert = db.prepare(`
      INSERT INTO equipment (
        id, name, category, created_at, serial_number, asset_tag, source_category,
        source_description, company, asset_type, brand_model, department, assigned_to,
        location, purchase_date, purchase_cost, inventory_condition, status, archived
      ) VALUES (
        @id, @name, @category, @createdAt, @serialNumber, @assetTag, @sourceCategory,
        @sourceDescription, @company, @assetType, @brandModel, @department, @assignedTo,
        @location, @purchaseDate, @purchaseCost, @inventoryCondition, @status, 0
      )
    `);

    for (const row of rows) {
      insert.run({
        id: nextEquipmentId(db, row.category),
        name: row.name,
        category: row.category,
        createdAt: now,
        serialNumber: row.serialNumber,
        assetTag: row.assetTag,
        sourceCategory: row.sourceCategory,
        sourceDescription: row.sourceDescription,
        company: row.company,
        assetType: row.assetType,
        brandModel: row.brandModel,
        department: row.department,
        assignedTo: row.assignedTo,
        location: row.location,
        purchaseDate: row.purchaseDate,
        purchaseCost: row.purchaseCost,
        inventoryCondition: row.inventoryCondition,
        status: row.status
      });
    }
    return db.prepare('SELECT COUNT(*) AS count FROM equipment').get().count;
  });

  const importedCount = importRows();
  if (importedCount !== rows.length) throw new Error(`Imported ${importedCount} rows; expected ${rows.length}.`);
  console.log(`Imported ${importedCount} equipment records into ${databasePath}.`);
} finally {
  db.close();
}