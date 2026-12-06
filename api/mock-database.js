export function createMockDatabase() {
  const tables = {
    id_sequences: new Map(),
    equipment: new Map(),
    categories: new Map(),
    events: new Map(),
    event_items: new Map(),
    scans: new Map(),
    repairs: new Map(),
    audit_log: new Map()
  };

  let scanId = 1;

  function generateId() {
    return crypto.randomUUID();
  }

  function prepare(sql) {
    const lowerSql = sql.toLowerCase().trim();
    
    return {
      run: (...params) => {
        if (lowerSql.includes('insert into id_sequences')) {
          const [prefix, value] = params;
          tables.id_sequences.set(prefix, value);
          return { changes: 1 };
        }
        if (lowerSql.includes('insert into equipment')) {
          const [id, name, category, created_at, serial_number, asset_tag, image_filename] = params;
          tables.equipment.set(id, { id, name, category, created_at, serial_number, asset_tag, image_filename, archived: 0 });
          return { changes: 1 };
        }
        if (lowerSql.includes('insert into categories')) {
          const [name, created_at] = params;
          tables.categories.set(name.toLowerCase(), { name, created_at });
          return { changes: 1 };
        }
        if (lowerSql.includes('insert into events')) {
          const [id, name, event_date, created_at, on_call_names, on_call_count, client_package, function_room] = params;
          tables.events.set(id, { id, name, event_date, created_at, on_call_names, on_call_count, client_package, function_room, completed: 0, completed_at: null });
          return { changes: 1 };
        }
        if (lowerSql.includes('insert into event_items')) {
          const [event_id, equipment_id, added_at] = params;
          const key = `${event_id}:${equipment_id}`;
          tables.event_items.set(key, { event_id, equipment_id, added_at });
          return { changes: 1 };
        }
        if (lowerSql.includes('insert into scans')) {
          const [event_id, equipment_id, phase, scanned_at, issue, note, condition, idempotency_key] = params;
          const id = scanId++;
          tables.scans.set(id, { id, event_id, equipment_id, phase, scanned_at, issue, note, condition, idempotency_key });
          return { lastInsertRowid: id, changes: 1 };
        }
        if (lowerSql.includes('insert into repairs')) {
          const [id, event_id, equipment_id, source_scan_id, repaired_by, repaired_at, issue, work_performed, needs_attention, created_at] = params;
          tables.repairs.set(id, { id, event_id, equipment_id, source_scan_id, repaired_by, repaired_at, issue, work_performed, needs_attention, created_at });
          return { changes: 1 };
        }
        if (lowerSql.includes('insert into audit_log')) {
          const [event_id, equipment_id, action, details, created_at] = params;
          const id = crypto.randomUUID();
          tables.audit_log.set(id, { id, event_id, equipment_id, action, details, created_at });
          return { changes: 1 };
        }
        if (lowerSql.includes('update events set completed = 1')) {
          const [completed_at, id] = params;
          const event = tables.events.get(id);
          if (event) {
            event.completed = 1;
            event.completed_at = completed_at;
          }
          return { changes: event ? 1 : 0 };
        }
        if (lowerSql.includes('update equipment set archived = 1')) {
          const [id] = params;
          const equip = tables.equipment.get(id);
          if (equip) equip.archived = 1;
          return { changes: equip ? 1 : 0 };
        }
        if (lowerSql.includes('delete from events')) {
          const [id] = params;
          tables.events.delete(id);
          return { changes: 1 };
        }
        if (lowerSql.includes('delete from scans')) {
          const [id] = params;
          tables.scans.delete(id);
          return { changes: 1 };
        }
        return { changes: 0 };
      },
      get: (...params) => {
        if (lowerSql.includes('select * from events where id = ?')) {
          return tables.events.get(params[0]);
        }
        if (lowerSql.includes('select * from equipment where id = ?')) {
          return tables.equipment.get(params[0]);
        }
        if (lowerSql.includes('select value from id_sequences where prefix = ?')) {
          return tables.id_sequences.get(params[0]) ? { value: tables.id_sequences.get(params[0]) } : undefined;
        }
        if (lowerSql.includes('select * from scans where idempotency_key = ?')) {
          for (const scan of tables.scans.values()) {
            if (scan.idempotency_key === params[0]) return scan;
          }
          return undefined;
        }
        if (lowerSql.includes('select count(*) as c from events where completed = ?')) {
          let count = 0;
          for (const e of tables.events.values()) {
            if (e.completed === params[0]) count++;
          }
          return { c: count };
        }
        if (lowerSql.includes('select count(*) as c from equipment')) {
          let count = 0;
          for (const e of tables.equipment.values()) {
            if ((params[0] === 1 || e.archived === 0) && (params[1] === '' || e.id.includes(params[1]) || e.name.toLowerCase().includes(params[1].toLowerCase()) || e.category.toLowerCase().includes(params[1].toLowerCase()))) {
              count++;
            }
          }
          return { c: count };
        }
        if (lowerSql.includes('select count(*) as c from scans')) {
          let count = 0;
          for (const s of tables.scans.values()) {
            if (s.event_id === params[0] && s.phase === params[1]) count++;
          }
          return { c: count };
        }
        if (lowerSql.includes('select * from scans where event_id = ? and phase = ? order by id desc limit 1')) {
          let latest = null;
          for (const s of tables.scans.values()) {
            if (s.event_id === params[0] && s.phase === params[1]) {
              if (!latest || s.id > latest.id) latest = s;
            }
          }
          return latest;
        }
        return undefined;
      },
      all: (...params) => {
        if (lowerSql.includes('select name from categories order by name')) {
          return Array.from(tables.categories.values()).map(c => ({ name: c.name }));
        }
        if (lowerSql.includes('select * from events where completed = ?')) {
          const completed = params[0];
          return Array.from(tables.events.values())
            .filter(e => e.completed === completed)
            .sort((a, b) => new Date(b.event_date) - new Date(a.event_date))
            .slice(params[1] || 0, (params[1] || 0) + (params[2] || 50));
        }
        if (lowerSql.includes('select equipment.*, count(distinct event_items.event_id) as event_count')) {
          const includeArchived = params[0] === 1;
          const search = params[1].toLowerCase();
          return Array.from(tables.equipment.values())
            .filter(e => (includeArchived || e.archived === 0) && (search === '' || e.id.toLowerCase().includes(search) || e.name.toLowerCase().includes(search) || e.category.toLowerCase().includes(search)))
            .slice(params[5] || 0, (params[5] || 0) + (params[6] || 50));
        }
        if (lowerSql.includes('select scans.*, events.name as event_name')) {
          const equipmentId = params[0];
          return Array.from(tables.scans.values())
            .filter(s => s.equipment_id === equipmentId)
            .map(s => ({ ...s, event_name: tables.events.get(s.event_id)?.name || '' }))
            .sort((a, b) => new Date(b.scanned_at) - new Date(a.scanned_at));
        }
        if (lowerSql.includes('select repairs.*, events.name as event_name')) {
          const equipmentId = params[0];
          return Array.from(tables.repairs.values())
            .filter(r => r.equipment_id === equipmentId)
            .map(r => ({ ...r, event_name: tables.events.get(r.event_id)?.name || '', needs_attention: Boolean(r.needs_attention) }))
            .sort((a, b) => new Date(b.repaired_at) - new Date(a.repaired_at));
        }
        if (lowerSql.includes('select') && lowerSql.includes('event_items') && lowerSql.includes('scans')) {
          const eventId = params[0];
          const items = [];
          for (const [key, ei] of tables.event_items.entries()) {
            if (ei.event_id === eventId) {
              const equip = tables.equipment.get(ei.equipment_id);
              if (equip) {
                let preScan = null, postScan = null;
                for (const s of tables.scans.values()) {
                  if (s.event_id === eventId && s.equipment_id === ei.equipment_id) {
                    if (s.phase === 'pre' && (!preScan || s.id > preScan.id)) preScan = s;
                    if (s.phase === 'post' && (!postScan || s.id > postScan.id)) postScan = s;
                  }
                }
                items.push({
                  id: equip.id, name: equip.name, category: equip.category,
                  pre_scan_id: preScan?.id, pre_scanned_at: preScan?.scanned_at,
                  pre_issue: preScan?.issue, pre_note: preScan?.note,
                  post_scan_id: postScan?.id, post_scanned_at: postScan?.scanned_at,
                  post_issue: postScan?.issue, post_note: postScan?.note,
                  post_condition: postScan?.condition
                });
              }
            }
          }
          return items.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
        }
        if (lowerSql.includes('select repairs.*, equipment.name as equipment_name')) {
          const eventId = params[0];
          return Array.from(tables.repairs.values())
            .filter(r => r.event_id === eventId)
            .map(r => {
              const equip = tables.equipment.get(r.equipment_id);
              return { ...r, equipment_name: equip?.name || '', equipment_category: equip?.category || '', needs_attention: Boolean(r.needs_attention) };
            })
            .sort((a, b) => new Date(b.repaired_at) - new Date(a.repaired_at));
        }
        if (lowerSql.includes('select scans.*, equipment.name as equipment_name')) {
          const eventId = params[0];
          return Array.from(tables.scans.values())
            .filter(s => s.event_id === eventId)
            .map(s => {
              const equip = tables.equipment.get(s.equipment_id);
              return { ...s, equipment_name: equip?.name || '', equipment_category: equip?.category || '' };
            })
            .sort((a, b) => b.id - a.id);
        }
        if (lowerSql.includes('select id from equipment where archived = 0')) {
          return Array.from(tables.equipment.values())
            .filter(e => e.archived === 0)
            .map(e => ({ id: e.id }));
        }
        if (lowerSql.includes('select equipment_id as id from event_items where event_id = ?')) {
          const eventId = params[0];
          return Array.from(tables.event_items.values())
            .filter(ei => ei.event_id === eventId)
            .map(ei => ({ id: ei.equipment_id }));
        }
        if (lowerSql.includes('select * from scans where event_id = ? and phase = ?')) {
          const eventId = params[0];
          const phase = params[1];
          return Array.from(tables.scans.values())
            .filter(s => s.event_id === eventId && s.phase === phase);
        }
        return [];
      }
    };
  }

  function exec(sql) {
    // Handle table creation - no-op for mock
  }

  function pragma(sql) {
    // No-op for mock
  }

  function close() {}

  return { prepare, exec, pragma, close, open: true };
}