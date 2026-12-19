# STM Shop — v3.0 Plan (Parking Lot)

**Status:** Parked. Not approved for implementation. Review after 2–5 months of real shop usage.
**Current release:** 2.0.0 — live at <https://stm-shop.vercel.app/>
**Owner:** Kirubel
**Last updated:** 2026-12-18

**Companion documents (local, untracked):** [`UI_BEHAVIOR.md`](./UI_BEHAVIOR.md), [`REPORTING.md`](./REPORTING.md), [`PITFALLS.md`](./PITFALLS.md), [`DEPLOYMENT.md`](./DEPLOYMENT.md)

> This document is a record of the 3.0 ideas discussed so far. Requirements may change once the shop has used 2.0 in production and the owner has gathered exact business, accounting, and workflow requirements. Nothing here should be coded until the "When to start 3.0" checklist at the end is satisfied.

---

## 1. Version policy until 3.0

| Release | Use for | Rules |
| ------- | ------- | ----- |
| **2.0.x (PATCH)** | Bugs, security fixes, small regressions, copy/style fixes | No schema changes. Keep the 2.0 behavior contract intact. |
| **2.x (MINOR)** | Small, low-risk, backward-compatible improvements such as themes and layout preferences | No destructive schema changes. Existing data and endpoints remain compatible. |
| **3.0.0 (MAJOR)** | Data-model changes and major workflows: units/conversions, VAT, AI photo import, migration foundation | Requires migrations against a copy of production data, backup/restore rehearsal, and explicit approval. |

**Timeline:** wait 2–5 months of real usage before starting 3.0. Use that window to collect bugs, workflow pain, paper examples, and actual user requests so priorities are based on evidence rather than guesses.

---

## 2. Scope summary

| Workstream | Target release | Depends on | Status |
| ---------- | -------------- | ---------- | ------ |
| A. Platform foundations: migrations, backup/restore rehearsal, settings/audit conventions | 3.0 (first) | — | Planned |
| B. Units and selling conversions (cartons/pieces, meters/rolls) | 3.0 | A | Idea agreed, design pending |
| C. VAT distinction, tax fields, Excel/VAT reports | 3.0 | A, requirements from accountant/ERCA | Requirements needed first |
| D. Photo/paper sales and purchase import with AI extraction | 3.0 | A, B, C (so drafts can carry units and tax correctly) | Review workflow locked; design pending |
| E. Themes and layout personalization (dark mode, dashboard layout, report layout) | Prefer 2.x; shared/server-side persistence can land in 3.0 | Design tokens | Idea agreed |

Notes:
- **E** is mostly a presentation/preferences feature with no schema impact if stored in `localStorage`. It can ship in 2.x if users want it earlier.
- **D** should be built last inside 3.0 because it creates sale/purchase drafts that must handle the unit and VAT fields introduced by B and C.
- Design the B + C schema together before writing either migration so the sales/purchase line schema is not migrated twice unnecessarily.

---

## 3. 2.x window (before 3.0)

### 3.1 Stabilization and operations
- Fix real bugs reported from daily shop use; keep a running issue log.
- Verify backups and test a restore against a copy before any future schema work.
- Keep Render awake with the `/api/health` monitor; watch TiDB storage/RU usage and Render service hours.
- Keep dependencies audited and patch security issues in 2.0.x.
- Record repeated manual workarounds from the shopkeeper. These are the strongest evidence for 3.0 priorities.

### 3.2 Discovery to collect during usage
- **Paper examples:** collect 20–30 real handwritten sales/purchase pages (English, Amharic, mixed) to test AI extraction accuracy later. Keep them private; they are shop records.
- **VAT requirements:** ask an accountant / the relevant authority about required fields, invoice numbering, VAT timing, MRC/FS numbers, and report format.
- **Unit examples:** list every way the shop buys and sells: cartons vs pieces, rolls vs meters, partial rolls, mixed pricing.
- **Usage pain:** what takes the most time, what causes mistakes, what users ask for first.
- **AI provider trial:** evaluate free-tier limits, privacy/data-use terms, image input support, and accuracy on the collected samples before committing.

### 3.3 Themes and personalization (preferred 2.x candidate)
Scope, from the owner's description:
- **Different themes/colors:** light/dark mode and possibly accent variants.
- **Dashboard layout:** show/hide and reorder dashboard panels (Today's sales, Today's purchases, credit deadlines, quick actions).
- **Report layout:** visible columns, density/compact view, default date range or filter preference.

Initial implementation rules:
- Store preferences in `localStorage` per browser/device, with a versioned key and a "Reset to defaults" action.
- Use CSS custom properties/design tokens; refactor hardcoded colors before adding dark mode.
- Respect `prefers-color-scheme` for the initial default; avoid a flash of the wrong theme before first paint.
- Check contrast in tables, modals, toasts, drawer, forms, and CSV/print views.
- Prefer simple toggles and up/down reorder controls for v1; drag-and-drop is optional polish, not required.
- Keep dashboard/report data logic unchanged: no fetch on mount, same pending guards, same `requestId` behavior, same Ethiopian-year report calculations.
- If the shop later needs preferences synced across devices, add a small preferences table/JSON in 3.0 rather than blocking the UI work on it.

---

## 4. Workstream A — Platform foundations (3.0 prerequisite)

Once production data exists, the 2.0 rule "edit `schema.sql` and re-import" is no longer safe. 3.0 needs proper schema evolution.

### 4.1 Migration tooling
- Keep a baseline schema and introduce numbered, forward-only migration files (for example `Backend/DataBase/migrations/001_*.sql`).
- Track applied migrations in a `schema_migrations` table.
- Use expand/contract changes where possible:
  1. Add new nullable columns/tables.
  2. Backfill in controlled batches.
  3. Switch code to read/write new fields.
  4. Keep old fields until verified, then remove in a later migration.
- Never edit historical migrations after they have been applied to production.
- Test every migration forward on a copy of the production schema/data. Verify row counts, totals, credit balances, and reports before and after.

### 4.2 Backup and rollback practice
- Take a fresh backup before every production migration.
- Rehearse restore into a separate database and verify key tables and totals.
- Prefer forward corrective migrations over destructive down-migrations.
- Plan a short maintenance window for risky 3.0 releases; document the exact rollback steps.

### 4.3 Data-model conventions for 3.0
- **Snapshot on transactions:** store the unit conversion factor, VAT rate/status, and prices used on the sale/purchase line at the time of the transaction. Do not recompute history from current product settings.
- **Precision:** keep money in integer cents/decimal helper logic; use fixed decimal types for meter/length quantities; never use floating-point equality for stock or totals.
- **Immutable financial history:** posted sales/purchases are corrected through explicit workflows, not silent overwrites. Keep archive flags/soft deletes as already used by 2.0.
- **Request IDs/idempotency:** keep the 2.0 `requestId` pattern for all mutations, including future import confirmation.
- **Audit metadata:** at minimum store created/updated timestamps, and add source/import metadata if photo import is added.

### 4.4 Shared preferences (only if needed)
- If preferences must sync beyond one browser, store a validated preferences JSON per shopkeeper (or shop profile) with defaults and schema validation.
- Avoid storing arbitrary unvalidated client JSON that could later break page rendering.

---

## 5. Workstream B — Units and selling conversions

### 5.1 Problem
The same product can be bought and sold in different units. Examples:
- Buy cartons, sell pieces; maybe break a carton and sell remaining pieces.
- Sell a roll of cable/cloth by the meter, or sell the whole roll.
- Different prices per selling unit.
- Stock must remain accurate no matter which unit was used in a sale or purchase.

This is not just an extra "unit" text field. Converting stock incorrectly, or losing the conversion snapshot, creates money and inventory errors.

### 5.2 Proposed model (to refine during 3.0 design)
- **Product base unit:** the stock-keeping unit, such as `piece` or `meter`.
- **Product selling units:** one or more entries per product, each with:
  - unit name (carton, piece, roll, meter, etc.)
  - conversion factor to the base unit (`1 carton = 12 pieces`, `1 roll = 50 meters`)
  - selling price for that unit (optional)
  - whether it is the default sales unit
- **Sale/purchase line snapshot:** line stores the chosen unit, factor, quantity in that unit, unit price, computed base quantity, and line total. Historical rows must display the original unit/factor even if the product's settings change later.
- **Stock quantities:** keep stock in the product's base unit; reject stock-typed mixed units and handle decimal precision explicitly.
- **Purchases:** receiving one carton increases base stock by the conversion factor.
- **Sales:** selling 2 pieces from a carton product deducts 2 base pieces; selling 1 carton deducts 12. Partial meters from a roll deduct the decimal length (for example 2.5 m).

### 5.3 Workflow and UI
- Product form: define base unit and optional additional units with factors and prices. Validate factors > 0 and clear labels.
- Sale/purchase line: unit dropdown per line; changing unit updates price default but does not silently change quantity/total. Show base stock equivalent.
- Quantities: integer-only for discrete units (pieces/cartons), decimals allowed only for measured units (meters) where configured. Use a decimal keypad and clear validation.
- Stock display: show stock in base unit plus a helpful equivalent summary (for example `3 cartons + 5 pieces`).
- Reports/CSV: make the unit explicit per line and handle mixed-unit aggregation correctly; do not add unrelated units together.
- Existing walk-in/customer/supplier and credit flows must continue to work with converted lines.

### 5.4 Migration/backfill
- Default every existing product to a single base unit (for example `piece`) and a matching default selling unit with factor 1.
- Backfill existing sale/purchase lines with the default unit/factor snapshot so historical totals and reports do not change.
- Preserve existing prices/totals exactly; test pre/post report totals on a production copy.

### 5.5 Edge cases and test surface
- Fractional meter quantities (2.5 m), whole-roll sales, partial carton sales, zero stock, low stock, stock guard rejection inside transaction.
- Price changes after a sale do not rewrite history.
- Unit changes/deactivation on a product do not break historical sale/credit views.
- Conversion rounding rules and line/total rounding verified with money helpers.
- Credit sale remaining balances unchanged by unit changes.
- Mobile layout for line rows with unit selectors and decimal inputs.
- Reports and CSV preserve unit labels and correct totals.

---

## 6. Workstream C — VAT and compliance reporting

### 6.1 Status
Requirements are not finalized. The owner will think about this in depth and confirm requirements with an accountant / relevant Ethiopian tax authority before schema freeze. Do not guess legal requirements.

### 6.2 Requirement checklist to settle first
- Is the shop VAT-registered? Are all sales vatable, or only some products/customers?
- Are prices entered VAT-inclusive or VAT-exclusive?
- Required fields: legal shop name, TIN, VAT registration number, MRC, FS number, buyer TIN/name, invoice/receipt number, others.
- Is VAT recognized at invoice time or payment time, especially for credit sales?
- How are credit notes, returns, discounts, and cancelled sales handled?
- Required invoice numbering rules (sequential, no gaps?).
- Required report period (monthly? Ethiopian or Gregorian calendar?) and official submission format.
- Whether a spreadsheet/Excel export is sufficient for the shop's workflow or whether an official/certified system format is legally required.
- Purchase VAT tracking requirements and supplier TIN capture.
- Rounding rules: per line vs invoice total; how to reconcile VAT totals.

### 6.3 Proposed model (to be finalized against requirements)
- **Shop tax profile:** legal name, TIN, VAT number, address, MRC/FS numbers as required, default VAT settings.
- **Product tax config:** default VAT status/rate per product, with the ability to override on a sale line where legally allowed.
- **Transaction snapshots:** on each sale/purchase (and line where needed), store:
  - VAT treatment (vatable, exempt, zero-rated, unclassified)
  - VAT rate used
  - price tax mode (inclusive/exclusive)
  - taxable base and VAT amount
  - gross total
  - invoice/receipt reference and sequence
  - buyer/supplier TIN where required
  - optional fiscal document fields (MRC/FS as confirmed)
- **Legacy rows:** existing 2.0 transactions must be marked explicitly (for example `legacy` / `unclassified`). Never retroactively invent VAT amounts for historical sales without the owner's decision.
- **Immutability:** a posted transaction is never recalculated using current VAT settings. Corrections happen through explicit credit notes/return workflows if required.

### 6.4 Reporting/export
- VAT summary report by period with: total sales, vatable sales, VAT collected, exempt/non-VAT sales, total purchases, input VAT, net VAT position (as applicable).
- Printable/exportable sales and purchase VAT registers.
- Excel (`.xlsx`) export requested by the owner; decide between a vetted library and CSV during design. CSV formula-injection prevention remains mandatory.
- Include shop TIN/VAT/MRC/FS fields in the prescribed header/format once confirmed.
- Clear label if an export is a management summary and not an official government filing artifact.
- Keep Ethiopian-year filtering client-side (no `ethiopian_year` table), while allowing the exact tax reporting period required by regulation.

### 6.5 Migration and correctness
- Add nullable/defaulted columns then backfill legacy transactions as unclassified.
- Run pre/post totals comparison on a copy of production data; every old sale/purchase total and credit balance must stay identical.
- Test rounding, VAT-inclusive vs exclusive totals, credit sales, discount interactions, reports, and CSV/Excel exports.
- Be careful with sensitive tax identifiers: they appear in exports and logs; ensure auth, CSRF, and log redaction remain enforced.

---

## 7. Workstream D — Photo/paper sales and purchase import

### 7.1 Goal
When the server/internet/phone is unavailable, the shop may write sales/purchases on paper. Later, the shopkeeper should be able to upload a photo of a written page, have AI extract a structured draft, review and correct every value, then save normal sales/purchases without manually re-typing everything.

### 7.2 Locked rules (non-negotiable)
1. **Mandatory human review:** AI output is only a draft. Nothing is written to sales, purchases, stock, or credits until the user confirms the review form.
2. **Same server validation:** confirmed rows pass through the existing validated transactional sale/purchase logic (stock guard, totals, credit calculations, idempotency).
3. **Never auto-create master data:** unknown products, customers, suppliers, or units are flagged and selected/created explicitly by the user, not guessed silently.
4. **Low confidence is visible:** missing/uncertain fields are highlighted for the user to fill.
5. **No duplicate posting:** confirmation uses a single `requestId` per draft and existing idempotency rules.
6. **Server-only API key:** AI provider keys stay in backend environment variables; the browser never talks directly to the AI provider.
7. **Untrusted input:** all extracted text/numbers/dates are treated as untrusted input and validated/escaped exactly like manual form input.
8. **Image validation:** server verifies size limit and actual content type (magic bytes/decode/re-encode), rejects oversized or malformed files, and never trusts client MIME type/filename.
9. **Privacy/retention:** confirm provider data-use terms; send only what is needed; define retention/deletion for uploaded images (default: delete temporary images after draft/confirmation unless the shop wants an archive).
10. **Graceful fallback:** if the AI provider is unavailable or the free quota is exhausted, the user can still create the sale/purchase manually with no lost data.
11. **Rate limits/cost caps:** per-session/IP limits and a daily quota ceiling prevent abuse or surprise quota exhaustion.
12. **No auto backdating without explicit date review:** the paper's business date must be visible and confirmed; it affects stock chronology and reports.

### 7.3 End-to-end flow
1. User opens "Import from photo" and selects/takes one or more images.
2. Frontend uploads to backend (not directly to provider), with pending guard and timeout.
3. Backend validates image, preprocesses/downscales safely, calls the provider via a server-side adapter with a structured prompt and strict response schema.
4. Backend parses/validates the provider response and returns a draft with per-field confidence/uncertainty flags; no database writes to sales/purchases yet.
5. Frontend shows a mandatory review screen/form prefilled with: business date, lines (product match, quantity, unit, price, total), payment method, customer/supplier, credit due date if applicable, VAT treatment if applicable, notes, and confidence warnings.
6. User resolves missing/ambiguous fields and confirms. The existing sale/purchase endpoint runs with `requestId`.
7. On success, show confirmation and clear temporary image data. On failure, keep values in the form and reuse the same `requestId` so retry is safe.

### 7.4 Provider/architecture decisions
- Candidate free tiers mentioned by the owner: Gemini or Groq. Evaluate vision/image-input support, accuracy, quotas, timeouts, and privacy terms before choosing.
- Build a small provider adapter (interface: image bytes + prompt/schema -> structured JSON) so the provider can be replaced without rewriting the form.
- Use timeouts; cap upload count/size; downscale images before sending where possible.
- Keep provider request/response logging free of secrets and avoid logging extracted personal data by default.
- Track rough usage/quota so the shop knows when free limits are near.

### 7.5 Data model options
**Phase 1 (preferred starting point):**
- Avoid a large persistent import subsystem at first.
- Upload/process image, return a draft JSON to the frontend, review in the existing create sale/purchase form, and submit to existing endpoints.
- Optional small metadata: `source` flag (manual vs paper import) on created transactions if useful for the owner; otherwise zero new schema.
- Temporary image files stored outside the repo/web root with short expiry, or only held in memory/temp storage during the request.

**Phase 2 (only if usage proves it is needed):**
- Persistent `import_batch` / `import_draft` tables to save unfinished drafts across sessions, hold reviewed line JSON, link to the created sale/purchase, track status (`pending`, `confirmed`, `discarded`), and manage image retention.
- Multi-page/multi-sale grouping and duplicate-photo detection.

### 7.6 Business flow details to settle
- **Backdated entries:** confirm how paper dates affect stock history and reports; restrict absurd future/very old dates; decide whether confirmation is blocked if stock would go negative at that date or current stock only.
- **Product matching:** normalized exact match first; fuzzy suggestions; ambiguous results require user choice. Never silently create a product.
- **Units:** paper may say "2 cartons" or "5 meters". The reviewed draft must use the Workstream B unit selector and snapshot conversion factors.
- **Totals:** compare line sums and written totals; flag mismatches instead of silently adjusting price/quantity.
- **Payment/credit:** require payment method; customer/supplier required if credit; walk-in credit remains forbidden; due date required for credit.
- **VAT:** if Workstream C is enabled, the draft must show VAT status/rate/amount clearly before confirmation.
- **Multiple sales on one page / multiple pages per sale:** support only what real shop paper actually needs; solve in Phase 2 if needed.

### 7.7 Quality, accuracy, and testing
- Before building the feature: test a free-tier provider with 20–30 real paper pages (English/Amharic/mixed handwriting) and measure field accuracy for dates, product names, quantities, prices, totals, and payment notes.
- Set a go/no-go threshold with the owner. If accuracy is too low or privacy/cost terms are unacceptable, keep manual entry only.
- Tests: mocked provider responses (valid, malformed, low-confidence, timeout, quota failure), image validation tests, review-form validation, idempotent confirmation, failure keeps form values, responsive mobile review layout, and no writes before confirmation.
- Security: mock/injected strings rendered safely, rate limiting on upload/process endpoints, body size limit, auth required, CSRF required, no secret exposure in logs/errors.

---

## 8. Workstream E — Themes and layout personalization (summary)

Already described in §3.3 as a preferred 2.x candidate. If any part waits for 3.0, it is only:
- Syncing preferences across devices via a validated server-side preferences record.
- More advanced layout templates if users request them after trying simple show/hide/reorder controls.

Non-goals for v1: full drag-and-drop page builders, arbitrary CSS editing, account/role management, or multiple named logins unless separately approved. (Current auth remains the single shared shopkeeper login; schema is already ready for additional accounts.)

---

## 9. Recommended order when 3.0 starts

1. **M0 — Discovery sign-off:** usage review, VAT requirements from accountant/authority, unit conversion rules, AI sample accuracy test and provider decision.
2. **M1 — Foundations:** migration tooling, baseline schema alignment, backup/restore rehearsal on a production copy, test fixtures.
3. **M2 — Units and conversions:** schema migration + backend validation/transactions + sale/purchase/product UI + reports/CSV + tests. Deploy behind careful verification with backup ready.
4. **M3 — VAT and compliance reports:** only after requirements are signed off; may share the sales/purchase migration design with M2; snapshot fields, legacy handling, VAT reports, Excel/CSV export.
5. **M4 — Photo/paper AI import:** build on final unit/VAT schema; start with Phase 1 review-only draft; add Phase 2 persistence only if real usage needs it.
6. **M5 — Optional personalization sync:** only if `localStorage` preferences in 2.x are not enough.

Do not start M2/M3 schema work until M1 migration/backup tooling is proven. Do not start M4 before units/VAT behavior is stable, because drafts must represent units and tax correctly.

---

## 10. Cross-cutting non-negotiables (carry forward from 2.0)

- **UI behavior contract:** no fetch on mount for dashboard/list screens; reads only on explicit action; mutating buttons pending-guarded with one `requestId` per intent, timeout/abort; modal closes only on confirmed success; failure keeps values and reuses `requestId`.
- **Auth/routing:** login always lands on `/Dashboard`; Lock always moves URL to `/login`; server-enforced lock, session cookie security, CORS allowlist with credentials, CSRF, rate limits, Helmet/morgan without request bodies.
- **Responsive UI:** all pages exist and work; hamburger always collapsed, opens half-screen left drawer; tables horizontally scrollable and fit; modals fixed/centered with high z-index; touch targets ≥44px; compact toolbar behavior preserved.
- **Reports:** Ethiopian-year selector computed client-side (no `ethiopian_year` table); export must not use `limit=10000`; credit report uses real routes; CSV formula-injection prefixing remains mandatory.
- **Code quality:** immutable updates; no new UI library or global state store without explicit approval; no `console.log`; small files/functions; full error handling; secrets only in environment variables; TDD with 80%+ coverage for code changes.
- **Verification gates:** backend tests, frontend tests, lint, build, security review, diff review, migration dry-run on a data copy, backup restore check, and responsive smoke testing before any release/commit.
- **Local-only files:** `docs/`, `SECURITY_REVIEW.md`, `Frontend/responsive-preview.html` remain local/untracked unless explicitly approved for commit. Keep lockfiles in sync with `package.json`.

---

## 11. When to start 3.0 — checklist

- [ ] 2–5 months of real production usage completed; 2.x is stable.
- [ ] Backup and restore rehearsal passed on a copy of the live database.
- [ ] Usage log reviewed: bugs fixed, top workflow pains identified, features prioritized by evidence.
- [ ] Unit conversion rules agreed: base units, factors, pricing per unit, rounding, partial piece/roll behavior.
- [ ] VAT requirements documented and confirmed with an accountant / relevant authority; export format and legal scope agreed.
- [ ] 20–30 real paper samples tested with a candidate AI provider; accuracy/privacy/quota terms accepted or feature deferred.
- [ ] Migration tooling design reviewed; production data copy available for dry runs.
- [ ] This plan updated with final requirements, milestones, and estimates; owner approves the 3.0 scope.

---

## 12. Open questions log

| Area | Question | Status |
| ---- | -------- | ------ |
| Units | Exact list of base units and selling units used by the shop | Open |
| Units | Allowed decimal precision for meters/cloth/cable | Open |
| Units | Rounding rule for converted quantities/prices | Open |
| Units | Should products support barcodes per unit? | Open |
| VAT | Is the shop VAT-registered; which sales/products are taxable? | Open |
| VAT | Inclusive vs exclusive price entry; invoice vs payment timing | Open |
| VAT | Required fields (TIN, MRC, FS, buyer TIN, invoice format) | Open |
| VAT | Required report format/period; Excel vs official filing requirements | Open |
| VAT | Returns/credit notes/discount handling | Open |
| AI import | Which provider meets accuracy/quota/privacy needs? | Open |
| AI import | Languages/handwriting types on real paper (English/Amharic/mixed) | Open |
| AI import | Image retention policy; keep with sale or delete after confirm? | Open |
| AI import | Paper date limits and stock-impact handling for backdated entries | Open |
| AI import | Do users need saved drafts/multi-page batches, or single-page MVP only? | Open |
| Personalization | Which dashboard panels and report columns should be customizable? | Open |
| Personalization | Preferences per-device only, or synced across devices later? | Open |

---

## 13. Release definition of done for 3.0

- All agreed workstreams implemented with TDD evidence and 80%+ coverage.
- Backend and frontend test suites pass; lint and build pass.
- Migration dry-run on a copy of production data shows unchanged historical totals/credit balances; backup restore verified.
- Security review completed; no secrets in code/logs; upload/auth/CSRF/rate-limit checks pass.
- Responsive and accessibility checks pass at mobile/tablet/desktop sizes (including themes if shipped).
- Reports/export verified (Ethiopian-year behavior, CSV injection safety, VAT/Excel formats where applicable).
- Existing 2.0 behavior contract preserved and verified.
- Deployment/rollback notes updated; production smoke test and post-deploy verification completed before announcing 3.0.0.
