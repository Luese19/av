# Event History Read-Only + Print Plan

## Goal
- After all post-load scans complete, navigate to completed-event history.
- In history view, event detail is read-only: no edit/delete/scan UI.
- Replace "Event CSV" with a "Print Event" button that prints the event detail.

## Implementation Tasks
1. In scan handler, when `postCount >= kitCount`, set `state.showHistory = true`, call `loadEvents(true)` and open event detail.
2. In `renderEventDetail`, detect `state.showHistory`; when true:
   - Hide toolbar edit/delete and scan form.
   - Show only details, kit summary, repairs.
   - Replace CSV link with `<button data-print-event>Print Event</button>`.
3. Add `printEvent()` using existing print area pattern; include event metadata, kit, scans, repairs.
4. Ensure non-history view retains current behavior.

## Risks
- Auto-navigation should not break manual phase switching.
- Print styling needs CSS review.
