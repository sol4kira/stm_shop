# UI Behavior: Action-Driven Reads and Button Guards

**Status:** proposed, awaiting approval. No code changed.
**Related:** [`PLAN.md`](./PLAN.md) §8, [`WORKLOAD.md`](./WORKLOAD.md), [`ACID.md`](./ACID.md) AC-09, [`PITFALLS.md`](./PITFALLS.md).

The user's requirement is deliberately simple: desktop reads happen because the user did something (mouse, keyboard, Refresh), and no mutating button can be spammed. This document turns that into testable rules.

## 1. Reads

- **No fetch on mount** for dashboard/list screens. The current `Dashboard.jsx:40-46` fires five reads as soon as the component mounts; that is the pattern to remove.
- Reads happen on an explicit action: a Load/Refresh button, a keyboard activation of that button, a filter change, a search submission, or opening a detail modal.
- No polling (`setInterval`), no hidden background refresh, no "just in case" reads on every render.
- After a successful write, refresh only the affected list once, as part of that action. Show a "Last updated" label based on the client's successful refresh time so stale data is visible.
- Filter changes in `Report.jsx` are user actions and may read; the yearly filter itself must be the Ethiopian-year selector from [`REPORTING.md`](./REPORTING.md), not Gregorian "This Year".

Observed mount reads include `Dashboard.jsx:40-46`, `Sales.jsx:31`, `Suppliers.jsx:26`, `SupplierCredits.jsx:27`, and `CustomerCredits.jsx:25-32`. The implementation pass should treat every mount `useEffect` that calls `fetch` as a candidate, not just the dashboard.

## 2. Mutating buttons

For **every** create, update, delete, pay, and save button:

1. On click, set a `pending` state immediately and generate one `requestId` for that intent.
2. While pending, disable the button, show a busy state, and ignore further clicks or Enter presses on that control.
3. Apply a client timeout (an `AbortController` is fine). On timeout, clear pending, show an error, and keep the form open.
4. On success: close the modal, clear the form, refresh the affected list once, clear pending. **Modal closes only on a confirmed successful save.**
5. On failure: keep the modal open, show a clear error, restore the button to enabled, keep the entered values, and let the user retry with the same `requestId`.
6. If the user cancels/closes during a pending request, abort it; the server-side idempotency key still protects against a request that already reached the server.

The client-side guard is UX. The actual protection is on the server: each mutating write stores `UNIQUE(requestId)` and performs its whole operation in one transaction. A retry with the same `requestId` returns the original result instead of applying the effect twice (AC-09). This matters most for credit payment (AC-01/AC-02) and sale creation/stock adjustment (F-01, AC-03).

Invalid markup to fix while there: `CustomerCredits.jsx:99` uses `type="close"` on a button; HTML only accepts `button`, `submit`, and `reset`. Use `type="button"`.

## 3. Specific current problems

| Screen | Current behavior | Required behavior |
| --- | --- | --- |
| `Dashboard.jsx:40-46` | Five reads on mount | Empty/placeholder state until Load/Refresh; one read per action |
| `CustomerCredits.jsx:90` Pay | Disabled only when amount is `0`; no in-flight guard | Disabled while pending; busy label; timeout; modal closes only on success |
| `CustomerCredits.jsx:107-126` Pay submit | `disabled={paymentError}`; repeated clicks can submit repeatedly | `disabled={paymentError || pending}`; single `requestId`; success closes modal |
| All list screens | Fetch on mount | Fetch on user action only |
| All save/delete buttons | No shared pending contract | Shared guard + server `requestId` idempotency |

## 4. Acceptance criteria for Phase 5

1. Mounting a dashboard/list screen issues zero `fetch` calls.
2. Clicking Load/Refresh, or activating it with the keyboard, issues exactly one read.
3. Two rapid clicks on Pay result in one HTTP mutation; the second click sees a disabled button.
4. A successful Pay closes the modal and refreshes the credit list once.
5. A rejected Pay leaves the modal open, re-enables the button, and keeps the entered amount.
6. A timed-out request re-enables the button and reports an error without leaving a half-applied change.
7. Replaying the same `requestId` against the API does not create a second payment, sale, or stock movement.
8. No mutating button in the audited screens lacks the pending guard.

---

## 6. Concrete UI design plan for this pass

This is **not** a redesign. The visual style, routes, sidebar, CSS modules, and page layouts stay as they are. Responsive/design reform is explicitly later work. The only UI changes in this pass are behavior, state handling, and a few small shared helpers.

### 6.1 Shape of the change

- Keep `App.jsx` routes, `SideBar.jsx`, `Header.jsx`, and existing `*.module.css` files.
- Keep Mantine and `react-hot-toast` as they are; do not introduce a new component library.
- Do not add a global store. Each screen keeps local state; that is enough for this app.
- Add a few small reusable pieces under `Frontend/src/hooks/` and `Frontend/src/components/`. They change behavior, not appearance.

### 6.2 Shared pieces to add

| Piece | Responsibility |
| --- | --- |
| `src/api/request.js` | One fetch wrapper: JSON body, `AbortSignal`, non-2xx → parsed error, optional `requestId`, no `console.log`. |
| `src/hooks/useActionFetch.js` | Holds `data / loading / error / lastUpdated`; fetches **only when an action callback is invoked**, never on mount; aborts previous in-flight read. |
| `src/hooks/usePendingMutation.js` | Holds `pending / error / requestId`; disables the control, applies a timeout, keeps the same `requestId` on retry, clears only on confirmed success. |
| `src/components/ActionModal.jsx` | Thin modal wrapper with a real `type="button"` close, `aria-busy={pending}`, focus return on close, and consistent error area. |
| `src/components/DataState.jsx` | Small loading / empty / error / last-updated block used by list screens. |

`Frontend/client.js` also gets an explicit check or safe default for `VITE_API_URL`; today it is `undefined` if the build variable is missing.

### 6.3 Screen-by-screen plan

**Dashboard** (`Dashboard.jsx`)
- Remove the five mount reads at lines 40–46.
- Add one **Refresh** button near the title. Activating it with mouse or keyboard triggers all five reads as one action.
- Show `DataState` with “Click Refresh to load” before the first action, and “Last updated …” after one.
- Keep the three tables and two total cards exactly as they look. Row/card click navigation stays.
- Overdue highlighting stays client-side on already-loaded data; it triggers no new read.

**Products / Customers / Suppliers / Sales / Purchases / Credits**
- Remove mount `fetch` effects; add Refresh.
- Search/filter remains local on loaded rows; no read per keystroke.
- Add Product, Edit, and Delete controls move to `usePendingMutation`.
- `Products.jsx` currently shows a hard-coded delete error; after the backend soft-delete exists, this becomes a real guarded request. Until then the UI state is documented, not silently left as a fake success.
- Fix invalid `type="close"` / `type="submit"` used for non-submit controls.

**CustomerCredits** — highest-risk screen
- Remove the two mount reads at lines 25–32; load credits on Refresh and customers on Refresh or when the Pay modal opens.
- Pay button disabled when amount is `0`, when invalid, or while `pending`.
- Pay modal shows **original amount, already paid, and remaining** once the backend exposes them. Today it shows the same balance twice because the schema destroys the original amount.
- Generate one `requestId` when the modal opens; reuse it on retry.
- On success: close modal, clear form, refresh the credit list once, toast success.
- On failure/timeout: keep modal open, keep amount, re-enable button, show inline error.
- Payment history stays a row-click read, plus one refresh after a successful payment.

**Report**
- Keep Today / This Week / This Month / Custom Date.
- Replace the Gregorian **This Year** button with an Ethiopian-year `<select>` built from `ethiopian_year`.
- Only completed years are selectable (`endDate < CURDATE()`).
- Label: Ethiopian year primary, GC span subtitle. Leap-transition years show the `Sep 12` span from [`REPORTING.md`](./REPORTING.md).
- Summary cards and detail modal come from the same action/snapshot; no two unrelated requests for numbers that must agree.
- Export no longer uses `limit=10000`; it uses the paginated/streaming endpoint.
- Customer-credit report point to a real route.
- Export and detail-modal buttons get pending guards.

### 6.4 One mutation, end to end

1. User clicks Pay → `requestId` already created when the modal opened.
2. `usePendingMutation` sets `pending`; button becomes disabled and shows busy text.
3. `request()` sends the mutation with a timeout/abort.
4. Success → modal closes, form clears, one affected-list refresh, success toast.
5. Failure or timeout → modal stays open, values stay, button re-enables, inline error shown, same `requestId` reused on retry.
6. A duplicate `requestId` at the server returns the original result instead of applying twice.

### 6.5 Test surface

Frontend currently has no test runner. Minimal proposal, pending approval:
- Add `vitest` + `@testing-library/react` + `jsdom` as dev dependencies.
- Unit-test `useActionFetch`: zero calls on mount, one call per action, abort on repeat.
- Unit-test `usePendingMutation`: double click → one call; success closes; failure keeps state; timeout re-enables.
- Component test for CustomerCredits Pay with a mocked `request()`: verifies disabled state and `requestId` reuse.
- Component test for Report selector: finished years only, EC label + GC span.
- One Playwright E2E later for the Pay flow once the backend endpoints exist.

### 6.6 Open UI decisions before implementation

- Confirm the shared-test dependency choice above (Vitest + RTL), or keep tests backend-only for now.
- Confirm the year-selector label default: **EC year number primary** with GC span subtitle.
- Confirm that "Refresh" is the desired action label for all list screens.

### 6.7 Implementation order once approved

1. `request.js`, `useActionFetch`, `usePendingMutation`, `ActionModal`, `DataState`.
2. Dashboard Refresh.
3. CustomerCredits Pay guard and modal states.
4. Remaining list screens: remove mount reads, add Refresh.
5. Report: Ethiopian-year selector, export fix, snapshot fix.
6. Fold the small a11y fixes (input `id`/`htmlFor`, button types, focus return, `aria-busy`) into each touched screen.

Backend money/stock TDD still comes before these UI commits, because several of these screens depend on the corrected endpoints.
