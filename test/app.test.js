import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closeDatabase, createDatabase } from '../src/database.js';

const db = createDatabase(':memory:');
const uploadDirectory = mkdtempSync(join(tmpdir(), 'av-equipment-images-'));
const app = createApp({ db, password: 'test-password', sessionSecret: 'test-session-secret-which-is-long-enough', uploadDirectory });
const agent = request.agent(app);

before(async () => {
  const response = await agent.post('/api/login').send({ password: 'test-password' });
  assert.equal(response.status, 200);
});

after(() => {
  closeDatabase(db);
  rmSync(uploadDirectory, { recursive: true, force: true });
});

test('API requires login before exposing shared inventory', async () => {
  const response = await request(app).get('/api/equipment');
  assert.equal(response.status, 401);
});

test('frontend and QR libraries are served locally', async () => {
  const page = await request(app).get('/');
  const qrGenerator = await request(app).get('/vendor/qrcode-generator/qrcode.js');
  const qrDecoder = await request(app).get('/vendor/jsqr/jsQR.js');
  const logo = await request(app).get('/marquis_logo_transparent_gold.png');
  assert.equal(page.status, 200);
  assert.equal(page.headers['x-content-type-options'], 'nosniff');
  assert.equal(page.headers['x-frame-options'], 'DENY');
  assert.match(page.headers['content-security-policy'], /script-src 'self'/);
  assert.match(page.text, /marquis_logo_transparent_gold\.png/);
  assert.match(page.text, /\/vendor\/qrcode-generator\/qrcode\.js/);
  assert.equal(qrGenerator.status, 200);
  assert.match(qrGenerator.text, /qrcode/);
  assert.equal(qrDecoder.status, 200);
  assert.match(qrDecoder.text, /jsQR/);
  assert.equal(logo.status, 200);
  assert.match(logo.headers['content-type'], /image\/png/);
});

test('unsafe API requests reject foreign origins and admin diagnostics require Super Admin', async () => {
  const crossSite = await agent.post('/api/events').set('Origin', 'https://attacker.example').send({ name: 'Injected', date: '2026-12-20' });
  assert.equal(crossSite.status, 403);

  const created = await agent.post('/api/admin/users').send({
    username: 'security-admin', displayName: 'Security Admin', password: 'security-test-password', role: 'ADMIN'
  });
  assert.equal(created.status, 201);
  const admin = request.agent(app);
  const login = await admin.post('/api/login').send({ username: 'security-admin', password: 'security-test-password' });
  assert.equal(login.status, 200);
  const diagnostics = await admin.get('/api/admin/integrity');
  assert.equal(diagnostics.status, 403);
  await agent.delete(`/api/admin/users/${created.body.id}`);
});

test('bulk equipment, event scans, repairs, and CSV exports work together', async () => {
  const equipmentResponse = await agent.post('/api/equipment').send({ name: 'Wireless microphone', category: 'Audio', quantity: 2 });
  assert.equal(equipmentResponse.status, 201);
  assert.deepEqual(equipmentResponse.body.map((item) => item.id), ['AUD-001', 'AUD-002']);

  const eventResponse = await agent.post('/api/events').send({ name: 'Opening night', date: '2026-12-05' });
  assert.equal(eventResponse.status, 201);
  const eventId = eventResponse.body.id;

  const scanResponse = await agent.post(`/api/events/${eventId}/scans`).send({
    equipmentId: 'AUD-001', phase: 'pre', issue: true, note: 'Intermittent connector'
  });
  assert.equal(scanResponse.status, 201);
  assert.equal(scanResponse.body.issue, true);

  const repairResponse = await agent.post(`/api/events/${eventId}/repairs`).send({
    equipmentId: 'AUD-001', sourceScanId: scanResponse.body.id, repairedBy: 'Alex',
    issue: 'Intermittent connector', workPerformed: 'Reseated connector', needsAttention: false
  });
  assert.equal(repairResponse.status, 201);
  assert.equal(repairResponse.body.needs_attention, false);
  const returnScan = await agent.post(`/api/events/${eventId}/scans`).send({
    equipmentId: 'AUD-001', phase: 'post', condition: 'Good'
  });
  assert.equal(returnScan.status, 201);

  const event = await agent.get(`/api/events/${eventId}`);
  assert.equal(event.body.kit.length, 1);
  assert.equal(event.body.repairs.length, 1);
  assert.equal((await agent.get(`/api/events/${eventId}/export.csv`)).text.includes('Reseated connector'), true);
  assert.equal((await agent.get('/api/equipment/export.csv')).text.includes('AUD-002'), true);
  assert.equal((await agent.get('/api/reports/attention.csv')).text.includes('Intermittent connector'), true);
});

test('dates and post conditions are validated and archived equipment cannot be scanned', async () => {
  const invalidDate = await agent.post('/api/events').send({ name: 'Invalid date', date: '2026-02-31' });
  assert.equal(invalidDate.status, 400);

  const event = await agent.post('/api/events').send({ name: 'Condition validation', date: '2026-02-28' });
  assert.equal(event.status, 201);
  const preScan = await agent.post(`/api/events/${event.body.id}/scans`).send({
    equipmentId: 'AUD-001', phase: 'pre'
  });
  assert.equal(preScan.status, 201);
  const missingCondition = await agent.post(`/api/events/${event.body.id}/scans`).send({
    equipmentId: 'AUD-001', phase: 'post'
  });
  assert.equal(missingCondition.status, 400);

  const postScan = await agent.post(`/api/events/${event.body.id}/scans`).send({
    equipmentId: 'AUD-001', phase: 'post', condition: 'Good'
  });
  assert.equal(postScan.status, 201);
  assert.equal(postScan.body.condition, 'Good');

  const archived = await agent.delete('/api/equipment/AUD-001');
  assert.equal(archived.status, 200);
  assert.equal(archived.body.archived, true);
  const archivedScan = await agent.post(`/api/events/${event.body.id}/scans`).send({
    equipmentId: 'AUD-001', phase: 'pre'
  });
  assert.equal(archivedScan.status, 404);
  await agent.delete(`/api/events/${event.body.id}`);
});

test('CSV exports neutralize spreadsheet formulas', async () => {
  const created = await agent.post('/api/equipment').send({
    name: '=SUM(1,1)', category: 'Spare', quantity: 1
  });
  assert.equal(created.status, 201);
  const csv = await agent.get('/api/equipment/export.csv');
  assert.match(csv.text, /'=SUM\(1,1\)/);
  await agent.delete(`/api/equipment/${created.body[0].id}`);
});

test('event kits can be built by category, all equipment, IDs, or copied from an event', async () => {
  const lights = await agent.post('/api/equipment').send({ name: 'LED fixture', category: 'Lighting', quantity: 2 });
  assert.equal(lights.status, 201);

  const source = await agent.post('/api/events').send({ name: 'Source kit', date: '2026-03-01' });
  const categoryKit = await agent.post(`/api/events/${source.body.id}/kit`).send({ mode: 'categories', categories: ['Lighting'] });
  assert.equal(categoryKit.body.added, 2);

  const target = await agent.post('/api/events').send({ name: 'ID kit', date: '2026-03-02' });
  const idKit = await agent.post(`/api/events/${target.body.id}/kit`).send({ mode: 'ids', ids: ['LIG-001', 'LIG-002'] });
  assert.equal(idKit.body.added, 2);
  const duplicateId = await agent.post(`/api/events/${target.body.id}/kit`).send({ mode: 'ids', ids: ['MISSING-001'] });
  assert.equal(duplicateId.status, 400);

  const copied = await agent.post('/api/events').send({ name: 'Copied kit', date: '2026-03-03' });
  const copyResult = await agent.post(`/api/events/${copied.body.id}/kit`).send({ mode: 'copy', sourceEventId: source.body.id });
  assert.equal(copyResult.body.added, 2);

  const all = await agent.post('/api/events').send({ name: 'All gear', date: '2026-03-04' });
  const allResult = await agent.post(`/api/events/${all.body.id}/kit`).send({ mode: 'all' });
  assert.equal(allResult.body.kit_count, 3);

  for (const eventId of [source.body.id, target.body.id, copied.body.id, all.body.id]) {
    await agent.delete(`/api/events/${eventId}`);
  }
  for (const item of lights.body) await agent.delete(`/api/equipment/${item.id}`);
});

test('undo removes only the latest scan in its phase', async () => {
  const created = await agent.post('/api/equipment').send({ name: 'Undo mic', category: 'Audio', quantity: 2 });
  const firstId = created.body[0].id;
  const secondId = created.body[1].id;
  const event = await agent.post('/api/events').send({ name: 'Undo test', date: '2026-12-05' });
  await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: firstId, phase: 'pre' });
  await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: secondId, phase: 'pre' });
  const undone = await agent.delete(`/api/events/${event.body.id}/scans/latest?phase=pre`);
  assert.equal(undone.status, 200);
  const detail = await agent.get(`/api/events/${event.body.id}`);
  assert.equal(detail.body.scans.length, 1);
});

test('categories, equipment serials, asset tags, and protected photos work end to end', async () => {
  const category = await agent.post('/api/categories').send({ name: 'Accessories' });
  assert.equal(category.status, 201);
  assert.deepEqual((await agent.get('/api/categories')).body.includes('Accessories'), true);
  const duplicateCategory = await agent.post('/api/categories').send({ name: ' accessories ' });
  assert.equal(duplicateCategory.status, 409);

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rbcAAAAASUVORK5CYII=', 'base64');
  const created = await agent.post('/api/equipment')
    .field('name', 'Compact DI')
    .field('category', 'Accessories')
    .field('serialNumber', 'SN-AV-100')
    .field('assetTag', 'TAG-AV-100')
    .field('quantity', '1')
    .attach('image', png, { filename: 'equipment.png', contentType: 'image/png' });
  assert.equal(created.status, 201);
  const item = created.body[0];
  assert.equal(item.serial_number, 'SN-AV-100');
  assert.equal(item.asset_tag, 'TAG-AV-100');
  assert.match(item.image_filename, /^[a-f0-9-]{36}\.png$/);
  const registerCsv = await agent.get('/api/equipment/export.csv');
  assert.match(registerCsv.text, /SN-AV-100","TAG-AV-100/);

  const image = await agent.get(`/media/${item.image_filename}`);
  assert.equal(image.status, 200);
  assert.match(image.headers['content-type'], /image\/png/);
  assert.equal((await request(app).get(`/media/${item.image_filename}`)).status, 401);

  const edited = await agent.put(`/api/equipment/${item.id}`)
    .field('name', 'Compact DI updated')
    .field('category', 'Accessories')
    .field('serialNumber', 'SN-AV-101')
    .field('assetTag', 'TAG-AV-101')
    .field('removeImage', 'true');
  assert.equal(edited.status, 200);
  assert.equal(edited.body.serial_number, 'SN-AV-101');
  assert.equal(edited.body.asset_tag, 'TAG-AV-101');
  assert.equal(edited.body.image_filename, null);
  assert.equal((await agent.get(`/media/${item.image_filename}`)).status, 404);

  const replacement = await agent.put(`/api/equipment/${item.id}`)
    .field('name', 'Compact DI with replacement image')
    .field('category', 'Accessories')
    .field('serialNumber', 'SN-AV-101')
    .field('assetTag', 'TAG-AV-101')
    .attach('image', png, { filename: 'replacement.png', contentType: 'image/png' });
  assert.equal(replacement.status, 200);
  assert.match(replacement.body.image_filename, /^[a-f0-9-]{36}\.png$/);
  assert.equal((await agent.get(`/media/${replacement.body.image_filename}`)).status, 200);

  const removeReplacement = await agent.put(`/api/equipment/${item.id}`)
    .field('name', 'Compact DI with replacement image')
    .field('category', 'Accessories')
    .field('serialNumber', 'SN-AV-101')
    .field('assetTag', 'TAG-AV-101')
    .field('removeImage', 'true');
  assert.equal(removeReplacement.status, 200);
  assert.equal(removeReplacement.body.image_filename, null);
  assert.equal((await agent.get(`/media/${replacement.body.image_filename}`)).status, 404);

  const duplicateSerial = await agent.post('/api/equipment').send({
    name: 'Duplicate serial', category: 'Accessories', serialNumber: 'SN-AV-101', quantity: 1
  });
  assert.equal(duplicateSerial.status, 409);

  const invalidImage = await agent.post('/api/equipment')
    .field('name', 'Invalid image')
    .field('category', 'Accessories')
    .field('quantity', '1')
    .attach('image', Buffer.from('not an image'), { filename: 'bad.png', contentType: 'image/png' });
  assert.equal(invalidImage.status, 400);

  const bulkWithSerial = await agent.post('/api/equipment').send({
    name: 'Ambiguous serials', category: 'Accessories', serialNumber: 'SN-AV-102', quantity: 2
  });
  assert.equal(bulkWithSerial.status, 400);
  await agent.delete(`/api/equipment/${item.id}`);
});

test('equipment search matches serial/tag, scan undo restores status, and alerts deduplicate', async () => {
  const created = await agent.post('/api/equipment').send({
    name: 'Stage Monitor', category: 'Audio', serialNumber: 'SN-SEARCH-99', assetTag: 'TAG-SEARCH-99', quantity: 1
  });
  assert.equal(created.status, 201);
  const itemId = created.body[0].id;

  const bySerial = await agent.get('/api/equipment?search=SN-SEARCH-99&offset=-5&limit=0');
  assert.equal(bySerial.status, 200);
  assert.equal(bySerial.body.equipment.some((item) => item.id === itemId), true);

  const byTag = await agent.get('/api/equipment?search=TAG-SEARCH-99');
  assert.equal(byTag.status, 200);
  assert.equal(byTag.body.equipment.some((item) => item.id === itemId), true);

  const second = await agent.post('/api/equipment').send({ name: 'Stage Wedge', category: 'Audio', quantity: 1 });
  const third = await agent.post('/api/equipment').send({ name: 'Stage Cable', category: 'Audio', quantity: 1 });
  const event = await agent.post('/api/events').send({ name: 'Logic Regression Test', date: '2026-12-10' });
  await agent.post(`/api/events/${event.body.id}/kit`).send({ mode: 'ids', ids: [itemId, second.body[0].id, third.body[0].id] });

  const pre1 = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: itemId, phase: 'pre' });
  assert.equal(pre1.status, 201);
  assert.equal(db.prepare('SELECT status FROM equipment WHERE id = ?').get(itemId).status, 'In Use');

  const pre2 = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: second.body[0].id, phase: 'pre' });
  assert.equal(pre2.status, 201);
  const openAlerts = db.prepare("SELECT COUNT(*) AS count FROM alerts WHERE event_id = ? AND type = 'missing_pre_scan' AND acknowledged_at IS NULL").get(event.body.id).count;
  assert.equal(openAlerts, 1);

  const postBad = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: itemId, phase: 'post', condition: 'Needs repair', note: 'Loose XLR' });
  assert.equal(postBad.status, 201);
  assert.equal(db.prepare('SELECT inventory_condition FROM equipment WHERE id = ?').get(itemId).inventory_condition, 'Needs repair');
  const summary = await agent.get('/api/dashboard/summary');
  assert.ok(summary.body.equipmentIssues >= 1);

  const undonePost = await agent.delete(`/api/events/${event.body.id}/scans/latest?phase=post`);
  assert.equal(undonePost.status, 200);
  assert.equal(db.prepare('SELECT status FROM equipment WHERE id = ?').get(itemId).status, 'In Use');

  const auditUndo = db.prepare("SELECT * FROM audit_log WHERE event_id = ? AND action = 'scan_undone' ORDER BY id DESC LIMIT 1").get(event.body.id);
  assert.ok(auditUndo);
  assert.ok(auditUndo.user_id);

  await agent.delete(`/api/events/${event.body.id}`);
  await agent.delete(`/api/equipment/${itemId}`);
  await agent.delete(`/api/equipment/${second.body[0].id}`);
  await agent.delete(`/api/equipment/${third.body[0].id}`);
});

test('excel import extracts rich text, formula results, and accurate row numbers', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const { parseEquipmentWorkbook } = await import('../src/excel-import.js');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Equipment');
  sheet.addRow(['Name', 'Category', 'Brand / Model']);
  sheet.addRow([{ richText: [{ text: 'Wireless ' }, { text: 'Mic' }] }, 'Audio', { formula: '"Shure ULXD"', result: 'Shure ULXD' }]);
  sheet.addRow(['', 'Audio', 'Missing name row']);
  sheet.addRow(['Moving Head', 'Lighting', { text: 'Robe MegaPointe', hyperlink: 'https://example.com' }]);
  const buffer = await workbook.xlsx.writeBuffer();
  const parsed = await parseEquipmentWorkbook(buffer);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.errors.length, 1);
  assert.equal(parsed.errors[0].row, 3);
  assert.deepEqual(parsed.rowNumbers, [2, 4]);
  assert.equal(parsed.rows[0].name, 'Wireless Mic');
  assert.equal(parsed.rows[0].brandModel, 'Shure ULXD');
  assert.equal(parsed.rows[1].brandModel, 'Robe MegaPointe');
});

test('lost equipment returns 409 on pre scan until restored by Super Admin', async () => {
  const created = await agent.post('/api/equipment').send({ name: 'Lost Speaker', category: 'Audio', quantity: 1 });
  const itemId = created.body[0].id;
  db.prepare("UPDATE equipment SET status = 'Lost' WHERE id = ?").run(itemId);
  const event = await agent.post('/api/events').send({ name: 'Restore Test Event', date: '2026-12-22' });

  const blocked = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: itemId, phase: 'pre' });
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /marked Lost/i);

  const restored = await agent.post(`/api/equipment/${itemId}/restore`);
  assert.equal(restored.status, 200);
  assert.equal(restored.body.status, 'Available');

  const allowed = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: itemId, phase: 'pre' });
  assert.equal(allowed.status, 201);

  await agent.delete(`/api/events/${event.body.id}`);
  await agent.delete(`/api/equipment/${itemId}`);
});

test('an item can only be scanned once per phase in the same event', async () => {
  const created = await agent.post('/api/equipment').send({ name: 'Single Scan Mic', category: 'Audio', quantity: 1 });
  const itemId = created.body[0].id;
  const second = await agent.post('/api/equipment').send({ name: 'Second Scan Mic', category: 'Audio', quantity: 1 });
  const secondId = second.body[0].id;
  const event = await agent.post('/api/events').send({ name: 'No Duplicate Scans', date: '2026-12-23' });

  const preFirst = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: itemId, phase: 'pre' });
  assert.equal(preFirst.status, 201);
  const preSecondItem = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: secondId, phase: 'pre' });
  assert.equal(preSecondItem.status, 201);

  const preDup = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: itemId, phase: 'pre' });
  assert.equal(preDup.status, 409);
  assert.match(preDup.body.error, /already scanned for PRE/i);

  const postFirst = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: itemId, phase: 'post', condition: 'Good' });
  assert.equal(postFirst.status, 201);

  const postDup = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: itemId, phase: 'post', condition: 'Good' });
  assert.equal(postDup.status, 409);
  assert.match(postDup.body.error, /already scanned for POST/i);

  const detail = await agent.get(`/api/events/${event.body.id}`);
  const itemScans = detail.body.scans.filter((scan) => scan.equipment_id === itemId);
  assert.equal(itemScans.length, 2);

  await agent.delete(`/api/events/${event.body.id}/scans/latest?phase=post`);
  const postAfterUndo = await agent.post(`/api/events/${event.body.id}/scans`).send({ equipmentId: itemId, phase: 'post', condition: 'Good' });
  assert.equal(postAfterUndo.status, 201);

  await agent.delete(`/api/events/${event.body.id}`);
  await agent.delete(`/api/equipment/${itemId}`);
  await agent.delete(`/api/equipment/${secondId}`);
});
