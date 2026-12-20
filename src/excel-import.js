import ExcelJS from 'exceljs';

const fieldMap = {
  name: 'name',
  category: 'category',
  serialnumber: 'serialNumber',
  serial: 'serialNumber',
  assettag: 'assetTag',
  company: 'company',
  assettype: 'assetType',
  brandmodel: 'brandModel',
  brand: 'brandModel',
  model: 'brandModel',
  department: 'department',
  assignedto: 'assignedTo',
  assigned: 'assignedTo',
  inventorycondition: 'inventoryCondition',
  condition: 'inventoryCondition',
  status: 'status'
};

function normalizeHeader(value) {
  return String(cellText(value)).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function cellText(value) {
  if (value == null) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) return value.richText.map((part) => part.text || '').join('');
    if ('result' in value) return cellText(value.result);
    if ('text' in value) return cellText(value.text);
  }
  return String(value);
}

export async function parseEquipmentWorkbook(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new Error('Workbook has no worksheets.');
  const headerRow = worksheet.getRow(1);
  const headers = [];
  headerRow.eachCell((cell, colNumber) => {
    headers[colNumber] = normalizeHeader(cell.value);
  });
  const columnMap = {};
  for (let col = 1; col <= headerRow.cellCount; col++) {
    const field = fieldMap[headers[col]];
    if (field) columnMap[col] = field;
  }
  if (!Object.values(columnMap).includes('name') || !Object.values(columnMap).includes('category')) {
    throw new Error('Workbook must include Name and Category columns.');
  }
  const rows = [];
  const rowNumbers = [];
  const errors = [];
  const maxRows = 5000;
  let rowCount = 0;
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    if (rowCount >= maxRows) return;
    const record = {};
    let hasData = false;
    for (const [col, field] of Object.entries(columnMap)) {
      const text = cellText(row.getCell(Number(col)).value).trim();
      if (text) hasData = true;
      record[field] = text;
    }
    if (!hasData) return;
    rowCount++;
    if (!record.name || !record.category) {
      errors.push({ row: rowNumber, error: 'Name and category are required.' });
      return;
    }
    rows.push(record);
    rowNumbers.push(rowNumber);
  });
  return { rows, rowNumbers, errors };
}
