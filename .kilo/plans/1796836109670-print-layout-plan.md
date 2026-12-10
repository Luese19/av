# Enhanced Event Print Layout Plan

## Goal
Improve `printEvent()` output with branded header, summary, styled table, and repairs section.

## Implementation
1. Update `printEvent()` HTML:
   - Header with app title, event name, date, metadata.
   - Summary chips: pre/post counts, repairs.
   - Styled table with zebra rows.
   - Repairs list.
2. Add print CSS in `public/styles.css` (or inline `<style>` in print area):
   - `@media print` layout, margins, font.
   - Table borders, header background.
   - Hide app shell.
3. Optional logo: use text "AV Inventory" or `/media`? Keep text to avoid asset dependency.

## Risks
- Print area uses `#printArea`; ensure styles scoped.
- Browser print preview differences.

## Validation
- Manual print preview check.
- `npm test` unaffected.
