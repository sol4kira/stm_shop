# STM Shop — Remediation & Database Plan

**Status:** proposed, awaiting approval. No code changed.
**Companion documents:** [`AUDIT.md`](./AUDIT.md) for findings, [`ACID.md`](./ACID.md) for transactional correctness, [`WORKLOAD.md`](./WORKLOAD.md) for the read/write profile, [`UI_BEHAVIOR.md`](./UI_BEHAVIOR.md) for action-driven reads and button guards, [`REPORTING.md`](./REPORTING.md) for Ethiopian-year reports, and [`PITFALLS.md`](./PITFALLS.md) for the recurring mistakes found during the audit. Every finding is referenced here as `F-xx` / `S-xx` / `AC-xx` / `W-xx` / `§n`.

> **Decisions recorded 2026-12-14**
> - **Database direction: Option B — stay on MySQL, self-hosted on an always-free VM.** Backend and database share the VM; the frontend stays on Vercel.
> - **Auth shape: confirmed — one shared shop login.** It is still modelled as a table row so a second account later is data, not a refactor.
> - **Reporting year: Ethiopian calendar** (usually Sep 11 – Sep 10; Sep 12 start/end in leap-transition years, with the exact boundary stored as data). No Gregorian `YEAR()` filter and no GC "This Year" selector for yearly reports. Verified boundaries are in [`REPORTING.md`](./REPORTING.md) §2–3.
> - **Desktop reads are action-driven** (mouse/key/Refresh), not a background heartbeat. Every mutating button is pending-guarded; the modal closes only after a successful save.
> - **Implementation: not started.** The owner is reading these documents first; UI reform and responsive layout are deliberately later work.

---

## 1. The decision to make

Your blocker is: *"the app needs MySQL and there is no free MySQL host."*

Before answering that, one finding changes the shape of the question:

> **The live database is not the schema in the repo** (`AUDIT.md` §7). Three controllers write an `isActive` column that `Backend/DataBase/schema.sql` does not contain. Whatever database you move to has to be built from the real schema, so step one is the same in every option.

With that acknowledged, here is the honest comparison.

---

## 2. Database options

The audit's conclusion in one line: **your SQL is your business logic.** 44 routes, 13 tables, 8 foreign keys, `ENUM` payment types, `DATE_FORMAT`/`TIME_FORMAT`/`CURDATE`/`IF()`, `LIMIT ? OFFSET ?` pagination, and `beginTransaction`/`commit`/`rollback` on the sale, purchase, and purchase-credit paths.

| | Option A — stay MySQL, managed free tier | Option B — MySQL on an always-free VM | Option C — PostgreSQL free tier | Option D — MongoDB Atlas free |
|---|---|---|---|---|
| Code change | ~none (env vars only) | ~none | rewrite all SQL in 7 controllers + 2 reports | **rewrite all 7 controllers, the data model, and every report** |
| Schema work | restore dump | restore dump | translate DDL, `ENUM`→type, `AUTO_INCREMENT`→identity | redesign as documents |
| Keeps transactions | Yes | Yes | Yes | Yes (replica set required) |
| Keeps joins / FKs | Yes | Yes | Yes | **No** — `$lookup` or app-side joins, FK constraints gone |
| Free tier durability | Usually sleeps, expires, or has a row/storage cap that a growing shop can hit | **Always on** — nothing expires | Free tiers are the most generous of the managed options | Free tier is genuine and permanent-ish |
| Ops burden on you | Lowest | Highest (patching, TLS, backups, firewall) | Low | Low |
| Risk of a rewrite introducing a money bug | None | None | Medium | **High** |
| Realistic effort | 0.5 day | 1–2 days | 5–8 days | **10–15 days** |

### Decision: Option B — always-free VM (selected 2026-12-14)

The trade accepted: **no vendor can pause, cap, or expire the database**, in exchange for owning the machine. Concretely that means the owner is responsible for OS patching, MySQL upgrades, TLS certificates, backups, and the firewall. Phase 4 is therefore not optional under this choice — it is the thing that makes the choice safe.

The rationale for staying on MySQL is unchanged and now decisive: the SQL is the business logic, so Option B is an infrastructure move with **zero application rewrite**. The effort saved versus Option C/D is 5–15 days, which is better spent on the three CRITICAL defects in Phase 1.

**A. Stay on MySQL, move to a MySQL-protocol-compatible managed free tier (e.g. TiDB Cloud Starter).**

Rationale:

1. **Zero application rewrite.** `mysql2` speaks the MySQL wire protocol; a compatible host is an `.env` change. Given the app currently has three CRITICAL money/inventory defects, spending 10–15 days on a Mongo rewrite *before* fixing them means 10–15 days of the ledger staying unsafe.
2. **The relational model is not your problem.** The audit found no architectural defect — it found missing validation, a missing transaction, and a missing column. Rewriting into documents solves none of those and removes the FK safety net that currently prevents orphaned sale items.
3. **Your reports are SQL-shaped.** Net profit, customer credit totals, and the purchase/sales summaries are `SUM` + `JOIN` + date filters. In Mongo these become aggregation pipelines that are harder to read, harder to debug, and easy to get subtly wrong.

Caveat you must verify at signup (these change often, and I could not confirm current limits): storage/row caps, whether the free tier pauses after inactivity, whether a card is required, and whether the region is close enough that the cashier isn't waiting.

**B. If "free" must also mean "always on, never expires":** an always-free VM (Oracle Cloud's free tier is the usual candidate) running MySQL + the Node process, with Caddy for TLS. Costs you maintenance evenings, and you own backups. This is the option I would pick if the shop depends on the app daily and a paused database at 8pm is unacceptable.

**C. Postgres** is a reasonable second choice *if* Option A's free tier proves unusable. It keeps the relational model, so the rewrite is mechanical — but it is still 5–8 days of translating every query, and every translated query is a chance to introduce a report bug.

**D. MongoDB: not recommended, and not because of taste.** It is the largest amount of work, the highest risk of silently changing a customer's balance, and it discards the constraints that currently protect your data. Choose it only if learning Mongo is itself a goal — in which case do it *after* the app is safe and hosted, as a separate exercise.

---

## 3. Sequencing (important)

**The database decision does not block the safety fixes.** Phases 0–2 are DB-agnostic. Doing them first means that whichever host you end up on, you are moving a *correct* application rather than porting bugs.

```
Phase 0  Define canonical schema + year boundaries  (blocks everything)
Phase 1  Fix the money and stock paths + idempotency  ← highest value per hour
Phase 2  Auth + middleware + validation (one shared login)
────────────────── host decision applied here ──────────────────
Phase 3  Provision, seed, deploy
Phase 4  Backup, health, logging
Phase 5  Ethiopian-year reports, action-driven reads, button guards
Phase 6  Optional: responsive reform, pagination, polish
```

The new requirements do **not** move the host decision earlier. They are local to the schema (year boundaries, `requestId`), the money paths (idempotency), and the frontend (reads and buttons), so they fit the existing phases without a rewrite.

---

## 4. Phase 0 — Define the canonical schema (1 day)

**Changed 2026-12-14:** the application has never been live and the database is empty, so there is no authoritative live schema to reverse-engineer. Phase 0 is therefore not a *reconciliation* — it is a **definition**, and that is a better position: the schema can be made correct on day one instead of being discovered and then repaired.

**Why first anyway:** the repo cannot recreate a working database today. `Backend/DataBase/schema.sql` omits `isActive`, which three controllers write to. Any deployment built from it fails on the first product insert.

| # | Task | Done when |
|---|---|---|
| 0.1 | Confirm `SELECT VERSION()` is **MySQL 8.0.16+** (or MariaDB 10.2+) — otherwise `CHECK` constraints are silently ignored | The version is recorded in the README |
| 0.2 | Rewrite `Backend/DataBase/schema.sql` as the canonical DDL: all 13 tables, `isActive`, `saleCreditOriginalAmount`, `requestId` with `UNIQUE(requestId)` on each mutating payment/credit table, the five indexes, and the ten `CHECK` constraints from `ACID.md` §3.5 | `mysql < schema.sql` on an empty server produces a database the app runs on unmodified; inserting the same `requestId` twice fails |
| 0.3 | Decide `isActive`'s fate: implement soft-delete properly, or remove it from the 3 write sites | No column is written by code and read by nobody |
| 0.4 | Add indexes: `sale(saleDate)`, `purchase(purchaseDate)`, `sale_credit(saleCreditAmount, saleCreditDueDate)`, `sale_credit(customerId)`, `purchase_credit(purchaseCreditId)`, `product(productQuantity)` | `EXPLAIN` on the report and dashboard queries shows `key` instead of `type: ALL` |
| 0.5 | Rewrite the `DATE(col)` predicates to half-open ranges (`col >= ? AND col < ? + INTERVAL 1 DAY`) **before** 0.4 takes effect | The index added in 0.4 is actually used (`EXPLAIN` confirms) |
| 0.6 | Introduce a migrations folder (`001_init.sql`, …) and a one-command runner | Schema changes are no longer manual edits to a live database |
| 0.7 | Write `docs/seed.sql` — a handful of products and two customers so a fresh install is testable | A clean checkout has a demonstrable working state |
| 0.8 | Add the `ethiopian_year` table (`ethiopianYear`, `startDate`, exclusive `endDate`) and seed the verified boundaries in [`REPORTING.md`](./REPORTING.md) §3 | Every yearly report resolves `year` to a half-open date range without calling `YEAR()` on a column |
| 0.9 | Add a boundary test that checks a sale on the first day is included and a sale on `endDate` is excluded | Tests pass for EC 2015, 2016 and 2019, including the Sep 12 start (EC 2016) and Sep 12 exclusive end (EC 2015/2019) |

**Risk if skipped:** every later phase validates against a schema that cannot be created from the repository, and yearly totals can silently move money into the wrong year.

**What this no longer contains:** no `mysqldump` of an existing database, no column discovery, no data reconciliation, no backfill. Those were priced for a live system and are now unnecessary.

---

## 5. Phase 1 — Fix the money and stock paths (2–3 days)

This is the phase I would start tonight if it were my family's ledger. Each item is written test-first.

| # | Fix | Finding | Acceptance |
|---|---|---|---|
| 1.1 | Make `createSaleCreditPayment` transactional, reject `amount <= 0`, reject `amount > balance`, lock the credit row (`SELECT … FOR UPDATE`) | F-02 | Overpayment and negative payment return 400 and change nothing; double-submit cannot double-apply |
| 1.2 | Check `affectedRows` on the stock decrement; abort and roll back when stock is short | F-01 | Selling more than stock returns 409/400 and leaves inventory and sales unchanged |
| 1.3 | Fix the `isActive` double-subtraction in the same UPDATE | F-01 | Active flag reflects actual remaining quantity |
| 1.4 | Validate sale/purchase payloads: non-empty items, positive quantity, non-negative price, payment ≤ total, `credit` present when type is `credit` | F-06 | `items: []` and tampered totals are rejected with 400 |
| 1.5 | Fix `createCustomer` to let the DB assign the id; return the real `insertId` | F-03 | Creating a customer with no id succeeds and returns a usable id |
| 1.6 | Replace the `^\d{10}$` phone regex with a permissive rule (digits, `+`, spaces, dashes; 7–15 digits) on both customer and supplier | F-04 | `+251 91 234 5678` is accepted |
| 1.7 | Implement soft-delete for products and filter `getAllProducts` / `getLowStockProducts` accordingly | F-08 | A product with sales history can be retired without a 500 |
| 1.8 | Add the five invariant tests from `AUDIT.md` §9 against a throwaway database | — | `npm test` exists and passes |
| 1.9 | Run the seven diagnostic queries in `ACID.md` §0 against the live database **before** changing code | AC-01…AC-13 | Any already-damaged rows are identified and reconciled deliberately, in one audited transaction |
| 1.10 | Require a client-generated `requestId` on every write; the `UNIQUE` constraint makes a retry/double-click return the original result instead of a second payment | AC-01, UI-02 | Two POSTs with the same `requestId` produce one row and one balance change |

**Full detail:** [`ACID.md`](./ACID.md) breaks Phase 1 down further — atomicity and isolation findings (`AC-xx`), the exact SQL pattern for each fix, and ten tests that each fail on today's code. The short version: three of seven mutating controllers use a transaction at all, `FOR UPDATE` appears nowhere, and credit payment is a two-commit money transfer. Every fix is local to an existing handler.

**Deliberately not in this phase:** pagination, response-shape cleanup, UI changes. Correctness first.

---

## 6. Phase 2 — Auth and middleware (2–3 days)

| # | Task | Finding |
|---|---|---|
| 2.1 | Single shop login: one `shop_user` table (or env-seeded credentials), bcrypt hash, JWT or signed httpOnly cookie. Model it as a *table* even with one row, so a second account later is data, not a refactor | S-01 |
| 2.2 | `requireAuth` middleware on every `/api` route except `/api/health` and the login route | S-01 |
| 2.3 | Frontend: login page, token storage, `Authorization` header in a shared client, redirect on 401 | S-01 |
| 2.4 | CORS allowlist from env (localhost + the Vercel domain) | S-02 |
| 2.5 | Central error handler: log the real error, return a generic message + correlation id | S-03 |
| 2.6 | Startup validation: fail fast if any `db_*` env var is missing; add `helmet`; add rate limiting on write routes | S-05, S-07 |
| 2.7 | Re-enable DB TLS verification (`rejectUnauthorized: true` with the provided CA) once the host is known | S-04 |

Scope note: one shared shop login is the right size here — a full multi-user role system is a Phase 6 conversation, not a prerequisite for going live safely.

---

## 7. Phase 3 — Provision and deploy (1–2 days)

### 7.1 Data to migrate: none

**Resolved 2026-12-14.** The application has never been live and the database holds no rows — you tried several hosts and none worked. There is nothing to dump, nothing to reconcile, and no cutover window.

That removes roughly a day from this phase and, more importantly, removes the only genuinely irreversible step in the whole plan (a data migration that silently changes a balance). The migration is now:

```bash
mysql -h <new-host> -u <app_user> -p stm_shop < Backend/DataBase/schema.sql
mysql -h <new-host> -u <app_user> -p stm_shop < docs/seed.sql
```

Verify afterwards: 13 tables exist, 8 foreign keys exist, every `CHECK` constraint is present (`SHOW CREATE TABLE`), and `/api/health` answers over TLS.

### 7.2 If the target is not MySQL (Option C/D)

Kept for completeness. Under Option B this section does not apply.

Only if you choose C or D. Rules that prevent a bad migration:

1. **Never recompute balances — copy them.** `saleCreditAmount` and `purchaseCreditAmount` are the *remaining* amounts, already adjusted by historic payments. Deriving them from payment rows is a different number and will disagree with what customers were told.
2. **Migrate parents before children**, in FK order: `customer`/`supplier` → `product` → `sale`/`purchase` → items/payments/credits.
3. **Preserve ids.** Do not let the new database reassign them; every FK depends on them.
4. **Verify with the same five invariants** from Phase 1 against the migrated data, plus: `SUM(sale_payment) + outstanding sale_credit` equals lifetime sales revenue.
5. **Run parallel for one week** — keep the old database readable, cut over writes only after the numbers reconcile.

### 7.3 Deploy

| # | Task | Done when |
|---|---|---|
| 7.3.1 | Set `VITE_API_URL` at build time; make `client.js` fail loudly if undefined | A build with a missing URL shows a clear error instead of silent `fetch` failures |
| 7.3.2 | Backend on a host that stays warm, with the frontend origin in CORS | Login works from the Vercel domain |
| 7.3.3 | `/api/health` runs `SELECT 1` | A DB outage reports unhealthy |
| 7.3.4 | Bind to `0.0.0.0`, trust the proxy, run behind TLS | No mixed-content warnings |
| 7.3.5 | Set `NODE_ENV=production` so stack traces stop leaking | Forced error returns no stack |

### 7.4 VM provisioning checklist (Option B)

The order matters: do not open a port before the firewall and TLS exist.

| # | Step | Notes |
|---|---|---|
| 7.4.1 | Create the always-free ARM instance; pick the region closest to the shop | Latency is felt at the counter, not by you |
| 7.4.2 | Create a non-root sudo user, disable password SSH, install the public key | Never run the app or MySQL as `root` |
| 7.4.3 | Firewall: allow 22 (SSH, key-only), 80, 443. **Block 3306 and the Node port from the internet** | MySQL must be reachable only from localhost |
| 7.4.4 | Install MySQL, run `mysql_secure_installation`, create a dedicated `stm_app` user with rights only on `stm_shop` | Not `root`, not `%` host |
| 7.4.5 | Bind MySQL to `127.0.0.1` and set `db_Host=127.0.0.1` | With localhost-only MySQL, TLS on the DB socket is not required (`S-04` becomes moot) |
| 7.4.6 | Install Node LTS, clone the repo, `npm ci` in `Backend/` | Use the lockfile, not `npm install` |
| 7.4.7 | Keep `.env` at `chmod 600`, owned by the app user | Confirm it is git-ignored before the first commit on the VM |
| 7.4.8 | Run the app under `systemd` (or `pm2`) with restart-on-failure and boot-start | A crashed process must come back without you |
| 7.4.9 | Caddy (or nginx + certbot) as a reverse proxy on 443 → `127.0.0.1:3000`, auto-TLS | The API needs HTTPS because the Vercel frontend is HTTPS |
| 7.4.10 | Point a subdomain (e.g. `api.<domain>`) at the VM, set `VITE_API_URL` to it, rebuild the frontend | Mixed content fails silently otherwise |
| 7.4.11 | Enable OS unattended security upgrades | This is the ongoing cost of Option B |
| 7.4.12 | Verify from outside: `curl https://api.<domain>/api/health` | Must return 200 over TLS, and 401 for a protected route |

**Free-tier caveat to check at signup:** some "always free" VMs are reclaimable after long idle periods or charge for the public IPv4 and block storage. Confirm the instance, the IP, and the disk are all inside the free allowance before migrating real data.

---

## 8. Phase 4 — Operations (1 day, this is the insurance policy)

| # | Task | Why it matters here |
|---|---|---|
| 4.1 | Nightly `mysqldump` to off-host storage, 30-day retention | This is a receivables ledger. Corruption without a backup is unrecoverable |
| 4.2 | **Perform an actual restore** into a scratch database and check row counts | An untested backup is a hope, not a backup |
| 4.3 | Structured request/error logs with request ids | Needed to answer "why is this customer's balance wrong" |
| 4.4 | Uptime check on `/api/health` with an alert to your phone | Free tiers pause; you want to know before the cashier does |
| 4.5 | A one-page runbook: how to restore, how to rotate credentials, what to do if the DB is down | Removes panic from the worst day |

---

## 9. Phase 5 — Data-entry and reporting fixes (1–2 days)

| # | Fix | Finding |
|---|---|---|
| 5.1 | Point the credit-report pagination at an existing route (or add `/report-details`) | F-05 — currently 404s |
| 5.2 | Remove the manual customer-ID field from `Customers.jsx` | F-03 |
| 5.3 | Show a real "insufficient stock" message in the sales UI instead of a generic toast | F-01 |
| 5.4 | Deduplicate sale/purchase list rows, or enforce one payment row per sale | F-07 |
| 5.5 | Normalise response shapes to one convention (`{ data, meta }`) across all routes | F-09 |
| 5.6 | Unify the payment sub-resource path (`/payments` both sides) | F-10 |
| 5.7 | Add a confirm dialog before deleting a product or customer | F-08 |
| 5.8 | Replace the GC "This Year" filter with an Ethiopian-year selector built from `ethiopian_year`; seed only years whose `endDate` has passed | UI-04, R-01 |
| 5.9 | Change yearly report `SELECT`s to `saleDate >= :start AND saleDate < :end`; remove `YEAR()`/`DATE_FORMAT` and the `limit=10000` export | R-02, W-01, W-04 |
| 5.10 | Make Dashboard/Report/Credit reads fire on an explicit Refresh or user action, with a last-updated label and no timers | UI-01 |
| 5.11 | Give every mutating button a pending state (`disabled` + `aria-busy`); clear it in `finally`; close the modal only on success | UI-02, UI-03 |
| 5.12 | Replace `type="close"` with `type="button"` and use real buttons for row navigation so a stray click does not trigger a read/write | UI-05 |

Full reasoning and test targets: [`UI_BEHAVIOR.md`](./UI_BEHAVIOR.md) and [`REPORTING.md`](./REPORTING.md).

---

## 10. Phase 6 — Optional, do when it hurts

- **Responsive UI reform** — after the ledger is correct. The current UI is "just a working thing"; rework it as a separate design pass (single-column under 768px, scrollable tables, 44px hit targets). Do not mix layout churn into the money fixes.
- Server-side pagination and filtering for sales/purchases/products (F-11). Only when a page load is visibly slow.
- A `Credits.jsx` landing page — it is currently a stub that the sidebar links to.
- Multi-user roles (owner vs cashier) and an audit log of who recorded each payment.
- Import/export for products and opening balances.
- Splitting the backend into `routes/` + `services/` + `repositories/` — only if the controller count grows.

---

## 11. Risk register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Free tier reclaims an idle VM or charges for IPv4/disk mid-business-day | Low–Medium | High | Confirm the free allowance covers instance + IP + disk (§7.4); uptime alert; Phase 4 backup |
| VM compromise because it is internet-facing and unpatched | Low–Medium | **Severe** | Key-only SSH, 3306 closed, Caddy TLS, unattended upgrades (§7.4) |
| One machine hosts both DB and app — a reboot takes both down | Medium | Medium | `systemd` restart-on-failure, boot-start, documented runbook (§4.5) |
| Bad schema migration corrupts a row | Low (empty now) | Medium | Constraints in 0.2, migrations in 0.6, Phase 4 backup before real reliance |
| Money bug introduced while "improving" sale code | Medium | High | Phase 1 is test-first; the five invariants gate every change |
| Schema dump misses a live-only column or index | Medium | Medium | `SHOW CREATE TABLE` all 13 tables, not a partial dump |
| Auth added late, after the API URL is already public | Medium | High | Treat the current ledger as already exposed; rotate anything sensitive |
| Scope creep into a rewrite | High | High | Option B exists precisely to avoid this; the workload (§WORKLOAD) confirms no throughput argument for Mongo |
| Wrong leap-day boundary puts a sale in the wrong yearly report | Medium | High | Store boundaries as data (`REPORTING.md` §3), test both Sep 11 and Sep 12 starts, never hand-code a formula from memory |
| Cashier double-clicks Pay and records two payments | Medium | High | Pending guard in UI + `requestId`/`UNIQUE` in DB (`UI_BEHAVIOR.md`, Phase 1.10) |
| Dashboard/report numbers are stale because reads only happened on mount | High | Medium | Explicit Refresh/action triggers, last-updated label, no polling (`UI_BEHAVIOR.md`) |
| Export pulls 10,000 rows in one request and times out | Low–Medium | Medium | Bounded chunks/streaming, disabled while in flight (`REPORTING.md` §5) |

---

## 12. Effort summary

| Phase | Effort | Blocking? |
|---|---|---|
| 0 — Schema define (not reconcile) | 1 day | **Yes — blocks all** |
| 1 — Money and stock | 2–3 days | Do before real use |
| 2 — Auth and middleware | 2–3 days | Required before public hosting |
| 3 — Provision and deploy | 1–2 days (no data to migrate) | Depends on Phase 2 for a safe cutover |
| 4 — Ops and backups | 1–1.5 days | **Required under Option B** |
| 5 — Data-entry, Ethiopian-year reports, UI guards | 1–2 days | No (W-01..W-06 fold into 0 and 5) |
| 6 — Optional (responsive reform, pagination) | — | No |

Realistic path to "safe to keep using every day": **7–10 working days** under Option B, of which the first two phases are the ones that protect the money. There is no migration day because there is no data. The responsive redesign is intentionally *not* counted here — it is a later design pass, not a safety fix.

---

## 13. Open items

Settled:

- [x] **Database direction** — Option B: MySQL self-hosted on an always-free VM, backend co-located, frontend on Vercel. No application rewrite.
- [x] **No live data.** The app has never been in production and the database is empty (several free MySQL hosts were tried, none worked). No migration or reconciliation step is needed.
- [x] **Authentication** — one shared shop login, still stored as a table row so a second account is data, not a refactor.
- [x] **Yearly reports use the Ethiopian calendar** (usually Sep 11 – Sep 10; Sep 12 in leap-transition years, exact boundaries stored as data). Year selector appears only after a year finishes.
- [x] **Desktop reads happen on user action**; mutating buttons are pending-guarded and modals close on save.
- [x] **No implementation until the documents are read.**

Still open:

1. **VM specifics** — which provider and region, and whether you want a subdomain for the API (`api.<yourdomain>`) rather than a bare IP.
2. **MySQL version on the VM** — 8.0.16+ required, or the `CHECK` constraints from `ACID.md` §3.5 are silently ignored (the worst possible failure mode: the schema looks right and enforces nothing).
3. **Year label shown in the selector** — default is the Ethiopian year number (e.g. `2018`) with the GC span as a small subtitle (`Sep 11 2025 – Sep 10 2026`; `Sep 12` starts in leap-transition years). Tell me if you prefer the GC span as the primary label.
4. **Start point** — when you have read the documents, say the word and I will begin with Phase 0 + Phase 1: canonical schema (`CHECK`s, indexes, original-amount column, `requestId`, year boundaries), then failing tests for the credit-payment and stock paths.

No implementation has been started. Nothing outside `docs/` has been modified.
