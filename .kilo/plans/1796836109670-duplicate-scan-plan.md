# Duplicate Scan Prevention Plan

## Goal
Prevent duplicate history entries when the same equipment is scanned more than once in the same event and phase.

## Decision
Return the existing scan record instead of inserting a new one.

## Implementation
1. In `POST /api/events/:id/scans`, after validating equipment, query:
   ```sql
   SELECT * FROM scans
   WHERE event_id = ? AND equipment_id = ? AND phase = ?
   ORDER BY id DESC LIMIT 1
   ```
2. If a row exists:
   - Do not insert a new scan.
   - Do not add another `event_items` row.
   - Return the existing scan with status `200` or `201`.
   - Optionally log an audit entry: `duplicate_scan_attempt`.
3. If no row exists, keep current insert flow.
4. Leave undo behavior unchanged; it still removes the latest scan for the phase.

## Edge Cases
- Different issue/condition on a repeat scan is ignored because the original record is returned.
- If the original scan is undone, a later scan creates a new record.
- Idempotency keys remain supported for client retries, but DB-level deduplication is the primary guard.

## Validation
- Scan the same item twice in the same phase; response returns the same scan id.
- `GET /api/events/:id` scan count does not increase.
- Equipment history no longer shows duplicate rows.
- Existing tests continue to pass.
