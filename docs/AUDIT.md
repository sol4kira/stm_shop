# STM Shop — Full Application Audit

**Repository:** `sol4kira/stm_shop` @ `main`
**Audit date:** 2026-12-14
**Scope:** complete source review of `Backend/` and `Frontend/`, schema, config, and repo hygiene.
**Method:** every tracked file read; API surface enumerated from all 7 routers and matched against every `fetch()` call in the frontend. No code was executed against a live database, and no files outside `docs/` were modified.

---

## 1. What this application is

A single-shop retail management app: products/inventory, sales, purchases, customers, suppliers, and two parallel credit ledgers (customer credit on sales, supplier credit on purchases).

| Layer | Reality |
|---|---|
| Frontend | React 19 + Vite 8, Mantine 9, `react-router-dom` 6, `xlsx`, `react-hot-toast` |
| Backend | Express 5 (CommonJS), `mysql2/promise`, `cors`, `dotenv` — 44 routes across 7 routers |
| Database | MySQL — 13 tables, 8 foreign keys, `ENUM` payment types |
| Auth | **none** |
| Tests | **none** (backend `npm test` is a stub that exits 1) |
| Size | 63 tracked files |

Inventory of the tracked tree is small and clean — there is no vendored bloat, no committed secrets, and no `node_modules`. That is unusual for a hobby project and worth preserving.

---

## 2. Architecture assessment

The layering (`Routes → Controllers → Config/db`) is consistent and easy to follow. There is no ORM, no validation library, and no service layer — controllers talk SQL directly. For an app of this size that is a defensible choice, and it is the main reason a database swap is expensive: **SQL is the business logic**.

Three structural consequences:

1. **The database is doing the work the application should do.** Stock decrements, credit balances, and payment math are all expressed as SQL mutations inside request handlers. There is no domain layer to test or reuse.
2. **Transactions exist but are applied unevenly.** `createSale` and `createPurchase` are correctly transactional. `createSaleCreditPayment` is not, and it is the one path that moves money.
3. **The two credit ledgers are near-duplicates with divergent behaviour.** Sale-credit payment lacks the validation and transaction that purchase-credit payment has. Fixing this by copy is how the divergence happened in the first place.

Verdict: the shape is sound, the execution has gaps concentrated in exactly the places that touch money and stock.

---

## 3. Data model

13 tables, all `InnoDB` (default), all with `INT AUTO_INCREMENT` surrogate keys:

```
customer ──< sale ──< sale_item >── product ──< purchase_item >── purchase >── supplier
              │                                                       │
              └──< sale_payment                                     └──< purchase_payment
              └──< sale_credit ──< sale_credit_payment                └──< purchase_credit ──< purchase_credit_payment
```

**Strengths**
- Foreign keys are actually declared and enforced (`sale.customerId`, `sale_item.productId`, etc.).
- `salePaymentType` / `purchasePaymentType` are `ENUM`s, so a typo cannot silently become a new payment method.
- Money is `DECIMAL(10,2)`, not `FLOAT`. Correct, and a decision many hobby projects get wrong.
- Credit balances are stored as *remaining amount* rather than derived from payments, which makes the dashboard queries trivial.

**Weaknesses**
- **No indexes beyond primary keys and FK helper indexes.** Every report filters on `DATE(saleDate)` and `DATE(purchaseDate)`. Those are non-sargable expressions, and there is no index on the date columns.
- **No `CHECK` constraints.** Negative quantities and prices are preventable at the schema level and currently are not.
- **`sale_credit.customerId` duplicates `sale.customerId`.** It can disagree with the parent sale. Nothing enforces consistency.
- **`purchase.supplierId`/`sale.customerId` are `NOT NULL`**, so a true "walk-in" sale with no customer record is impossible without a sentinel customer row.
- **No `ON DELETE` policy.** Deletes that hit a referenced row fail with a raw FK error (see F-09).
- **No `isActive` column**, yet the code writes one. See §7.
- **No timestamps other than the implicit ones** — no `updated_at`, no audit trail. For a system tracking who took money on credit, there is no record of change.

---

## 4. Correctness and data-integrity defects

Severity reflects business impact for a live retail shop.

### F-01 — Stock can be oversold silently (CRITICAL)

`salesControllers.js:29-42` decrements stock with a guard:

```sql
UPDATE product
SET productQuantity = productQuantity - ?,
    isActive = IF(productQuantity - ? <= 0, 0, 1)
WHERE productId = ? AND productQuantity >= ?
```

The `AND productQuantity >= ?` guard means the UPDATE simply matches **zero rows** when stock is insufficient. The result is never inspected. The preceding `sale_item` INSERT has already happened, and the transaction commits anyway.

Net effect: a sale for 50 units of a product with 3 in stock is recorded, the sale total is charged, and inventory is left at 3. Inventory and revenue permanently disagree, and nobody is told.

Related, same statement: MySQL evaluates single-table UPDATE assignments left to right, so the second line reads the **already-decremented** `productQuantity` and subtracts the quantity again. `isActive` therefore flips to 0 roughly one line-item early.

### F-02 — Credit payment can drive a balance negative and is not atomic (CRITICAL)

`saleCreditControllers.js:87-126`:

- no `amount > 0` check → a payment of `-500` **increases** the outstanding balance
- no overpayment cap → paying 5000 against 400 leaves `saleCreditAmount = -4600`
- two separate statements (`INSERT` payment, `UPDATE` credit) with **no transaction** → a failure between them loses the payment or the credit adjustment
- read-then-write with no lock → two concurrent payments both read the same balance and both succeed

The purchase-side equivalent (`purchaseCreditControllers.js:69-135`) does all four correctly. This is the single highest-value fix in the codebase: it sits on the path where the shop collects real cash from real neighbours.

### F-03 — `createCustomer` requires a client-supplied primary key (HIGH)

`customerControllers.js:56-70`:

```js
if(!customerId || !customerName || !customerPhoneNumber) → 400
INSERT INTO customer(customerId, customerName, customerPhoneNumber) VALUES(?,?,?)
```

- The table has `AUTO_INCREMENT`, but the API makes `customerId` mandatory, so the UI asks a shopkeeper to invent a number (`Customers.jsx:59` renders a free-text ID input).
- Duplicate or non-numeric input reaches the DB and surfaces as a generic 500.
- The success message interpolates `result.insertId` **inside a string literal**, so it returns the text `"customerId: result.insertId"` instead of the new id.

### F-04 — Phone validation rejects normal phone numbers (HIGH)

`/^\d{10}$/` is applied to `customerPhoneNumber` and `supplierPhoneNumber`. Any number stored with a country code (`+251…`), spaces, or dashes is rejected; any 11-digit local format is rejected. In an Ethiopian retail context this will block real customers at the counter.

### F-05 — Customer-credit report pagination is broken (MEDIUM)

`Report.jsx:368` and `Report.jsx:387` request `/api/sale-credit/report-details`, but `saleCreditRouter.js:22` exposes `/report-summary` and there is no `report-details` route. Paging the customer-credit modal returns 404 and the table never advances.

### F-06 — Sale and purchase creation trusts the client completely (HIGH)

`createSale` / `createPurchase` accept `items`, `payment`, and `credit` as-is:

- no check that `items` is a non-empty array (`[]` produces a zero-total sale that still consumes an id and a payment row)
- no check that `payment.salePaymentAmount` matches the computed total
- no check that `credit` exists when `paymentType === 'credit'` → `TypeError` on `credit.saleCreditAmount`, caught and returned as a 500
- negative `quantity` or `salePrice` accepted → total can go negative
- `productId` never verified to exist before insert

Frontend validation exists (`Purchases.jsx:101`, `hasPaymentError`) but is trivially bypassed and is the *only* validation.

### F-07 — `getAllSale` / `getAllPurchase` duplicate rows on split payments (MEDIUM)

Both list queries `LEFT JOIN` the payment table. The schema permits multiple payment rows per sale. If a sale is ever paid in two parts, it appears twice in the list, and `saleTotalAmount` is counted twice by anything summing the response.

### F-08 — `deleteProduct` hard-deletes and will fail forever after (HIGH)

`productControllers.js:88-105` runs `DELETE FROM product`. Every product that has ever been sold or purchased is referenced by `sale_item` / `purchase_item`, so the delete fails with a raw FK error returned as a 500. There is no way to retire a discontinued product, and the `isActive` flag that would have provided one is written by the controllers but never read by any query.

### F-09 — Inconsistent response shapes for the same resource (MEDIUM)

| Endpoint | Returns |
|---|---|
| `GET /api/sale-credit` | bare array |
| `GET /api/sale-credit/:id` | `{ rows: [...] }` |
| `GET /api/sale-credit/customer/:id` | `{ rows: [...] }` |
| `GET /api/sale-credit/:id/payments` | bare array |

`CustomerCredits.jsx` handles this, but any new caller must special-case each endpoint. The purchase-credit side has the same split.

### F-10 — Payment sub-resource is singular on one side only (LOW)

`GET /api/sale-credit/:creditId/payments` vs `GET /api/purchase-credit/:creditId/payment`. The frontend matches each, so nothing breaks today; it is a trap for the next change.

### F-11 — Unbounded list endpoints (MEDIUM)

`GET /api/sales`, `/api/purchase`, `/api/products`, `/api/customer`, `/api/supplier` return every row. The frontend then sorts and filters in memory (`Sales.jsx:47-61`, `Products.jsx:42-51`). Fine at 200 sales; painful at 20,000, and the whole dataset crosses the wire on every page load.

### F-12 — No transaction around stock adjustment on manual product edit (LOW)

`updateProduct` lets `productQuantity` be set to any value directly, bypassing the sale/purchase ledger. A shopkeeper can silently correct stock with no record — sometimes desirable, but it means inventory figures are not auditable.

---

## 5. Security findings

The app has **no authentication and no authorization of any kind**. Every one of the 44 routes is public. Given that this system records customer debts and payment history, this is the most serious category in the audit — more serious than any single bug above.

### S-01 — Fully open API (CRITICAL)

`server.js` mounts all routers with no middleware. Anyone who learns the backend URL can read every customer's name, phone number, and outstanding debt, record fake payments, or delete products. The URL is discoverable from the deployed frontend bundle (`VITE_API_URL` is inlined at build time).

### S-02 — `cors()` with no allowlist (HIGH)

`app.use(cors())` reflects any origin. Combined with S-01, any website can script the API from a visitor's browser.

### S-03 — Internal errors returned to clients (HIGH)

Every controller returns `error.message` in 500 bodies, e.g. `salesControllers.js:63`:

```js
res.status(500).json({message:"Sale failed",error:error.message});
```

This exposes SQL fragments, table and column names, FK constraint names, and connection details. It is free reconnaissance.

### S-04 — `ssl: { rejectUnauthorized: false }` (MEDIUM)

`db.js` disables certificate validation on the database connection. Any TLS connection is accepted, including a man-in-the-middle. `Backend/ca.pem` is committed (a public CA certificate — **not** a secret), which suggests the intent was verification that was then switched off to make a connection error go away.

### S-05 — No rate limiting, no body size limit, no security headers (MEDIUM)

`express.json()` has the default 100 kb limit (acceptable) but there is no `helmet`, no rate limit on write routes, and no request logging. A single loop can create thousands of sales.

### S-06 — No input schema validation anywhere (HIGH)

No Zod/Joi/express-validator. Validation is ad-hoc `if` statements in a handful of controllers and different rules in the frontend. This is the root cause of F-01, F-03, F-04, and F-06.

### S-07 — Secrets handling is correct, but fragile (LOW)

`.env` is git-ignored and absent from the repo; no credentials are committed. However `db.js` reads `db_Username`, `db_Host`, `db_Port`, `db_Password`, `db_Database` with **no startup check** — a missing variable surfaces as a confusing connection error at the first request instead of a clear failure at boot.

**No exposed credentials were found.** `ca.pem` is a public certificate; `.vscode/settings.json` contains a username (`root`) but no password.

---

## 6. Reliability and operational readiness

- **No error-handling middleware.** Express 5 forwards async rejections, but there is no final handler, so unhandled errors return Express's default HTML error page (which includes a stack trace outside production).
- **No graceful shutdown.** `mysql2` pool is never drained on `SIGTERM`; deploys can cut in-flight transactions.
- **No health dependency check.** `/api/health` returns `OK` without touching the database, so a host that is up but disconnected from MySQL reports healthy.
- **No logging.** `console.log` on boot only. No request ids, no error context, no way to investigate a wrong balance after the fact.
- **No migrations.** `schema.sql` is a one-shot create script. The live database has already diverged from it (§7), and there is no mechanism to evolve it safely.
- **No session/audit of who did what.** Single shared access, so "who recorded this payment" is unanswerable.

---

## 7. Schema drift — reconcile before anything else

This is a blocker for *every* other plan, including the database decision.

| Evidence | Meaning |
|---|---|
| `productControllers.js:51` inserts `isActive` | The code expects a column |
| `salesControllers.js:33` and `purchaseControllers.js:30` update `isActive` | Two more writers |
| `Backend/DataBase/schema.sql:14-23` — `product` has no `isActive` | The repo schema does not have it |
| The app is deployed and reportedly worked | The live database **does** have it |

So the authoritative schema is **the live database, not the repo**. Consequences:

- Anyone who rebuilds from `schema.sql` gets an app where product creation fails with `Unknown column 'isActive'`.
- `isActive` is written in three places and read in zero. It has no effect on any query — `getAllProducts` is `SELECT * FROM product`. It is a half-finished soft-delete feature.
- `root/schema.sql` (workspace root, outside the clone) is a 1596-byte MySQL dump header with **zero tables**, UTF-16LE encoded. `mysql` and `Stm_shop.session.sql` are empty files. None of these are sources of truth.

**Action:** dump the live schema (`SHOW CREATE TABLE` for all 13 tables) and commit it as `Backend/DataBase/schema.sql`, replacing the stale file. Do this before touching hosting, because whatever database is chosen must be created from the *real* schema.

---

## 8. Deployment readiness

Current topology: Vercel for the frontend (`vercel.json` rewrites all paths to `/index.html`, correct for a client-side router), backend on an unspecified host with a cloud MySQL.

| Gate | Status |
|---|---|
| Frontend build reproducible | Yes — lockfile committed |
| SPA routing on Vercel | Correct |
| `VITE_API_URL` required with no fallback (`client.js`) | Build succeeds with an undefined API base, then every request fails at runtime with no clear error |
| Backend start | `node Src/server.js`, port from `PORT` or 3000 |
| Backend bound to a public host | No `0.0.0.0` binding, no proxy trust config |
| DB connection verified at boot | No |
| Auth | **none** |
| Tests / CI | **none** |
| Error observability | **none** |
| Backup / restore tested | Unknown — no script, no documented procedure |

For a system that holds a family business's receivables ledger, the absence of backup and restore verification is the risk that would hurt most and costs the least to fix.

---

## 9. Test coverage

Zero. No test runner in either package, no test files, `Backend/package.json` `"test"` exits non-zero by design, `Frontend` has `eslint` only.

The cheapest high-value tests are not UI tests. They are transactional invariants that can run against a throwaway database:

1. Selling more than stock is rejected and changes nothing.
2. A credit payment greater than the balance is rejected.
3. A negative payment is rejected.
4. A sale with an empty item list is rejected.
5. Sum of credit payments equals the reduction in `saleCreditAmount`.

These five would have caught F-01, F-02, and F-06 before the app ever handled a real transaction.

---

## 10. Repo hygiene

Good: no `node_modules` tracked, no secrets, lockfiles committed, small history, `Frontend/vercel.json` correct, ESLint configured, README documents the stack and lessons learned.

Minor cleanup available: `Frontend/Products.htm` (stale Vite dev artifact), `Backend/DataBase/create_db.sql` (single `CREATE DATABASE` line — fine, but trivial), `ca.pem` (unused while `rejectUnauthorized: false`), and the workspace-root empty SQL files (outside the repo).

---

## 11. Findings summary

| ID | Finding | Severity | Area |
|---|---|---|---|
| S-01 | No authentication or authorization on 44 routes | CRITICAL | Security |
| F-02 | Sale credit payment: non-atomic, accepts negatives and overpayment | CRITICAL | Money |
| F-01 | Stock oversell succeeds silently; `isActive` math off by one | CRITICAL | Inventory |
| F-06 | Sale/purchase creation trusts client entirely | HIGH | Money |
| F-08 | Product delete always fails once sold; `isActive` unused | HIGH | Inventory |
| F-03 | Customer ID required from client; wrong success message | HIGH | Data entry |
| F-04 | Phone regex rejects real phone numbers | HIGH | Data entry |
| S-03 | Raw `error.message` returned to clients | HIGH | Security |
| S-06 | No schema validation layer | HIGH | Security |
| S-02 | CORS allows any origin | HIGH | Security |
| F-05 | Customer-credit report pagination 404s | MEDIUM | Frontend |
| F-07 | Split payments duplicate sale/purchase rows | MEDIUM | Reporting |
| F-09 | Inconsistent `{rows}` vs array responses | MEDIUM | API |
| F-11 | Unbounded list endpoints | MEDIUM | Performance |
| S-04 | DB TLS verification disabled | MEDIUM | Security |
| S-05 | No rate limit / headers | MEDIUM | Security |
| F-10 | Singular/plural payment sub-resource | LOW | API |
| F-12 | Manual stock edits bypass ledger | LOW | Auditability |
| S-07 | No env validation at boot | LOW | Ops |
| §7 | Repo schema missing `isActive` | BLOCKER | Schema |

---

## 12. Bottom line

The app is better structured than its defect list suggests: correct foreign keys, correct `DECIMAL` money, correct route ordering, and real transactions on the two paths where they were remembered. The problems are concentrated and fixable:

1. **The sale-credit payment path is unsafe** — fix before the next customer pays.
2. **There is no authentication** — the receivables ledger is public.
3. **Stock and credit invariants are enforced by the frontend** — the backend must own them.
4. **The repo schema is not the real schema** — dump it before migrating anything.
5. **Nothing is tested or backed up** — cheap to add, expensive to omit.

None of these are architectural. All of them are contained in the controllers, the middleware layer that does not yet exist, and one missing column in a schema file. That matters for the next decision: the relational model itself is not the problem.
