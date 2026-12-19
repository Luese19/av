import Database from 'better-sqlite3';
import { createClient } from '@supabase/supabase-js';

const sourcePath = process.argv[2];
if (!sourcePath) throw new Error('Usage: node src/migrate-sqlite-to-supabase.js <sqlite-backup-path>');
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.');
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const sqlite = new Database(sourcePath, { readonly: true, fileMustExist: true });
const tables = [
  'id_sequences', 'equipment', 'categories', 'users', 'events', 'crew',
  'event_crew', 'crew_availability_rules', 'crew_availability_overrides', 'event_items',
  'scans', 'repairs', 'inventory_discrepancies', 'audit_log', 'notifications'
];
const batchSize = 250;

try {
  for (const table of tables) {
    const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all();
    for (let offset = 0; offset < rows.length; offset += batchSize) {
      const { error } = await supabase.from(table).insert(rows.slice(offset, offset + batchSize));
      if (error) throw new Error(`Import failed for ${table} at row ${offset}: ${error.message}`);
    }
    console.log(`${table}: ${rows.length} rows imported`);
  }
  console.log('Import completed. Review row counts and run integrity checks before switching the app.');
} finally {
  sqlite.close();
}
