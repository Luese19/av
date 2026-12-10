# Excel Import Integration Plan

## Goal
Allow authenticated users to upload an Excel workbook and bulk-create equipment records, mapping spreadsheet columns to existing equipment fields.

## Recommended Dependency
- `exceljs` (MIT, streaming reader, good header handling).

## Architecture
- Backend endpoint: `POST /api/equipment/import` (multipart, field `file`).
- Parse first worksheet, read header row, map columns by normalized header names.
- Validate each row; insert in a single transaction.
- Return `{ imported, skipped, errors }`.

## Column Mapping (normalized)
- name (required)
- category (required)
- serialNumber
- assetTag
- company
- assetType
- brandModel
- department
- assignedTo
- inventoryCondition
- status

## Validation
- Required: name, category.
- Quantity defaults to 1 row = 1 item.
- Unique serial/asset tag enforcement; duplicate rows skipped with error entry.
- Max rows (e.g. 5000) to prevent abuse.

## Implementation Steps
1. Add `exceljs` to dependencies.
2. Add `parseEquipmentWorkbook(buffer)` utility in `src/excel-import.js`.
3. Add endpoint in `src/app.js` using multer memory storage.
4. Transactional insert using `nextEquipmentId`.
5. Frontend: upload button + file input + result summary in equipment view.
6. Add tests for parsing and endpoint.

## Rollout
- Backup DB before first import (follow PDF import pattern).
- Feature flag optional via env `ENABLE_EXCEL_IMPORT`.

## Risks
- Large files memory usage (use streaming if needed).
- Header mismatch; provide clear error messages.
- Duplicate identifiers causing partial failure; transaction rollback on fatal errors, per-row skip for duplicates.
