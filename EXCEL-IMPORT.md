# Excel Import Feature

This document describes the technical requirements for importing equipment via an Excel workbook.

## Upload Requirements

- Format: `.xlsx` (ExcelJS workbook)
- First worksheet is used; all others are ignored.
- Row 1 must contain a header row.
- Maximum 5000 data rows per import.

## Columns

### Mandatory

| Column | Aliases | Type | Constraints |
|--------|---------|------|-------------|
| Name | `name` | String | Required, non-empty after trim |
| Category | `category` | String | Required, non-empty after trim |

### Optional

| Column | Aliases | Type | Constraints |
|--------|---------|------|-------------|
| Serial Number | `serialNumber`, `serial` | String | Max 120 chars |
| Asset Tag | `assetTag` | String | Max 120 chars |
| Company | `company` | String | Free text |
| Asset Type | `assetType` | String | Free text |
| Brand/Model | `brandModel`, `brand`, `model` | String | Free text |
| Department | `department` | String | Free text |
| Assigned To | `assignedTo`, `assigned` | String | Free text |
| Inventory Condition | `inventoryCondition`, `condition` | String | Free text |
| Status | `status` | String | Free text |

## Header Matching

- Header names are case-insensitive.
- Non-alphanumeric characters are ignored.
- Unknown headers are ignored.

## Data Rules

- All cell values are coerced to strings and trimmed.
- Empty rows are skipped.
- A row missing `Name` or `Category` is recorded as an error and skipped.
- Serial number and asset tag uniqueness is enforced by the database; duplicates return an error.

## Error Handling

- Missing `Name`/`Category` columns causes the entire import to fail with: "Workbook must include Name and Category columns."
- Per-row errors are returned with row numbers.
- Imports are limited to 5000 rows.