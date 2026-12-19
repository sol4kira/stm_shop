# STM Shop — ACID Review & Fix Plan

**Companion to:** [`AUDIT.md`](./AUDIT.md) and [`PLAN.md`](./PLAN.md)
**Question answered:** where does the application fail to guarantee Atomicity, Consistency, Isolation, or Durability — and what is the smallest correct fix?
**Status:** review only. Nothing changed.

---

## 0. The invariant checks (post-launch)

> **Update 2026-12-14 — the application is not live and the database holds no rows.**
> That removes the *reconciliation* half of this document. There is no damaged data to find and
> repair, so the queries below are not a pre-fix step — they become the **regression checks you run
> after Phase 1 ships and again every month**, and each one should keep returning zero rows forever.
> It also means the schema can be corrected while it is still empty, which is the cheapest moment
> that will ever exist (see §3.5).

These queries are read-only and safe to run. Each returns rows **only if that invariant is broken**.

```sql
-- Q1. Sale totals that don't equal the sum of their line items
SELECT s.saleId, s.saleTotalAmount,
       SUM(i.salePrice * i.quantity) AS computedTotal
FROM sale s JOIN sale_item i ON i.saleId = s.saleId
GROUP BY s.saleId, s.saleTotalAmount
HAVING ABS(s.saleTotalAmount - SUM(i.salePrice * i.quantity)) > 0.005;

-- Q2. Negative credit balances (overpayment or a negative payment was accepted)
SELECT * FROM sale_credit     WHERE saleCreditAmount     < 0;
SELECT * FROM purchase_credit WHERE purchaseCreditAmount < 0;

-- Q3. Payments recorded against a credit that is already at/below zero
--     (payments happened after the debt was cleared)
SELECT sc.saleCreditId, sc.saleCreditAmount, COUNT(p.saleCreditPaymentId) AS payments
FROM sale_credit sc JOIN sale_credit_payment p ON p.saleCreditId = sc.saleCreditId
GROUP BY sc.saleCreditId, sc.saleCreditAmount
HAVING sc.saleCreditAmount <= 0 AND COUNT(p.saleCreditPaymentId) > 0;

-- Q4. Same payment recorded twice (double-click / retry)
SELECT saleCreditId, saleCreditPaymentAmount, DATE(saleCreditPaymentDate) AS d, COUNT(*) AS n
FROM sale_credit_payment
GROUP BY saleCreditId, saleCreditPaymentAmount, DATE(saleCreditPaymentDate)
HAVING COUNT(*) > 1;

-- Q5. Credit attached to a different customer than its sale
SELECT sc.saleCreditId, sc.customerId AS creditCustomer, s.customerId AS saleCustomer
FROM sale_credit sc JOIN sale s ON s.saleId = sc.saleId
WHERE sc.customerId <> s.customerId;

-- Q6. Impossible stock
SELECT * FROM product WHERE productQuantity < 0;

-- Q7. Sales whose payment total exceeds the sale total
SELECT s.saleId, s.saleTotalAmount, SUM(sp.salePaymentAmount) AS paid
FROM sale s JOIN sale_payment sp ON sp.saleId = s.saleId
GROUP BY s.saleId, s.saleTotalAmount
HAVING SUM(sp.salePaymentAmount) > s.saleTotalAmount + 0.005;
```

**Interpretation:** any rows in Q1, Q2, Q5, Q6, or Q7 mean real data is inconsistent and needs a reconciliation pass *before* the code fix, not after. Q3 and Q4 are evidence of double collection — the customer paid twice and the ledger recorded it as legitimate. On an empty database every query returns zero rows, which is the expected result and the only result you can rely on once Phase 1 ships.

---

## 1. Where the app actually stands on ACID

Only **three of seven** mutating controllers use a transaction at all. `FOR UPDATE` appears **nowhere** in the codebase.

| Write path | Transaction | Row lock | Guard checked | Verdict |
|---|---|---|---|---|
| `POST /sales` | Yes | Implicit (UPDATE) | **No** (F-01) | **C broken** |
| `POST /purchase` | Yes | Implicit | n/a | A✓ C~ I✓ D✓ |
| `POST /sale-credit/:id/payment` | **No** | **No** | **No** | **A, C, I broken** |
| `POST /purchase-credit/:id/payment` | Yes | **No** | Yes | **I broken** |
| `POST /products` | n/a (1 stmt) | n/a | partial | A✓ D✓ |
| `PUT /products/:id` | n/a (1 stmt) | **No** | n/a | **I broken** (lost update) |
| `DELETE /products/:id` | n/a (1 stmt) | n/a | n/a | A✓, but destructive |
| `POST /customer` | n/a (1 stmt) | n/a | partial | A✓ |
| `PUT /customer/:id` | n/a (1 stmt) | **No** | **none** | **I broken** |
| `DELETE /customer/:id` | n/a (1 stmt) | n/a | n/a | A✓ |
| `POST /supplier` | n/a (1 stmt) | n/a | partial | A✓ |
| `PUT /supplier/:id` | n/a (1 stmt) | **No** | **none** | **I broken** |
| `DELETE /supplier/:id` | n/a (1 stmt) | n/a | n/a | A✓ |

Single-statement writes are atomic by definition — InnoDB commits or rolls back the whole statement. The danger is always **multi-statement write sequences** and **read-then-write sequences**, which is exactly where the money is.

---

## 2. Findings

### AC-01 — Sale-credit payment has no atomicity (CRITICAL)

`saleCreditControllers.js:109-116`

```js
await db.query('INSERT INTO sale_credit_payment(...) VALUES (?, ?)', [...]);   // commit #1
await db.query('UPDATE sale_credit SET saleCreditAmount = ? WHERE ...', [...]); // commit #2
```

Two independent autocommit statements. Each is durable on its own.

**Failure:** the INSERT succeeds and the UPDATE fails (deadlock, lock timeout, process killed, connection dropped mid-request). The payment exists; the balance is unchanged. The customer has a receipt, the debt is still on the books, and the cashier will ask for it again. There is no trace that the two were meant to be one operation.

**This is the single worst defect in the application** — it is a two-statement money transfer with no transaction, which is the textbook atomicity violation.

### AC-02 — Credit balance updates lose concurrent payments (CRITICAL)

No `FOR UPDATE`, no atomic guarded decrement. Both credit paths do read → validate → write:

```js
const [rows] = await db.query('SELECT saleCreditAmount FROM sale_credit WHERE ...', [id]);
const finalAmount = rows[0].saleCreditAmount - amount;   // computed in application memory
await db.query('UPDATE sale_credit SET saleCreditAmount = ? WHERE ...', [finalAmount, id]);
```

Under InnoDB's default **REPEATABLE READ**, the plain `SELECT` is a non-locking snapshot read. Two concurrent payments of 300 against a 400 balance:

| | Tx A | Tx B |
|---|---|---|
| SELECT | sees 400 | sees 400 (same snapshot) |
| Validate | 300 ≤ 400 ✓ | 300 ≤ 400 ✓ |
| UPDATE balance | writes 100 | writes 100 (**overwrites A**) |
| INSERT payment | 300 | 300 |

Result: two payment rows totalling 600, against a ledger that says 100 remains from an original 400. **300 of real cash is unaccounted for.** Note this affects `createPurchaseCreditPayment` too — it has the transaction and the validation, but not the lock, so it is atomic and still not isolated. That is the subtle one: it *looks* fixed.

### AC-03 — Sale commits a state that violates its own inventory invariant (HIGH)

`salesControllers.js:29-42`. The guard `AND productQuantity >= ?` is correct isolation — it prevents a negative stock write even under concurrency. But `affectedRows` is never checked, so the transaction commits having decremented nothing while having inserted a `sale_item` for goods that were never in stock.

Atomicity is satisfied (the whole sale commits), isolation is satisfied (no negative quantity), and **consistency is violated** (the committed state contradicts the inventory ledger). A transaction can be perfectly atomic and still commit an invalid state — this is that case.

### AC-04 — Totals are computed in JavaScript floats and never reconciled (HIGH)

`salesControllers.js:21-22`:

```js
const itemTotal = item.salePrice * item.quantity;   // JS binary float
totalAmount += itemTotal;
```

Then `sale.saleTotalAmount` is written from that JavaScript number. The database stores `DECIMAL(10,2)`, but the *value* was already rounded by IEEE-754 arithmetic, and nothing in the schema enforces `sale.saleTotalAmount = SUM(sale_item.salePrice * quantity)`. Worse, `salePrice` itself arrives from the client (`Sales.jsx:78`), so the total is **client-authoritative**: a tampered or buggy browser can post a total that has no relationship to the items.

**Failure:** three items at 19.99 → JS produces `59.97000000000001`, stored as `59.97`. Harmless here. But with mixed discounts and repeated edits the stored total can drift from the sum of line items by a cent, and there is no query that would ever tell you.

### AC-05 — Product edits overwrite concurrent sales (HIGH)

`productControllers.js:71-74` writes `productQuantity` blindly. Scenario:

1. Owner opens the product edit form at 09:00 — quantity 20.
2. Cashier sells 5 units at 09:05 — quantity becomes 15.
3. Owner saves the form at 09:10 — quantity is written back to **20**.

The five units are back in stock. No error, no audit trail, no way to notice. This is a classic lost update and it is *more* likely here than in most systems, because the same field is written by both the human edit form and the sales transaction.

### AC-06 — `isActive` drifts because only some writers maintain it (MEDIUM)

Three code paths write `isActive` (`productControllers.js:51`, `salesControllers.js:33`, `purchaseControllers.js:30`) and `updateProduct` writes `productQuantity` **without** touching it. So editing a product's quantity to 0 leaves it "active"; restocking via the edit form leaves it "inactive". No query reads the column, so the drift is invisible — but it is unmaintained state that a future soft-delete will trust.

### AC-07 — The original credit amount is destroyed, so payments cannot be audited (MEDIUM)

`saleCreditControllers.js:113-116` overwrites `saleCreditAmount` in place:

```sql
UPDATE sale_credit SET saleCreditAmount = ? WHERE saleCreditId = ?
```

The column holds the *remaining* balance. Once payments are applied, **the original debt is gone**. You cannot answer "this customer borrowed 4,000, paid 1,500, now owes 2,500" from `sale_credit` alone — you would have to reconstruct it from `sale.saleTotalAmount - sale_payment.salePaymentAmount`, which only works for credits created by the current sale flow and breaks the moment anything else writes a credit.

Without a stored original, the invariant `original = SUM(payments) + remaining` cannot be checked at all. That is why Q3/Q4 in §0 can only *hint* at double collection rather than prove it.

### AC-08 — Report pages read from two different snapshots (MEDIUM)

`getSalesDetails`, `getPurchaseDetails`, and `getCustomerCreditsReportDetails` each run the page query and then a separate `COUNT(*)` query in autocommit. Between them another request can insert or delete rows, so `totalRows`/`totalPages` can disagree with the page actually returned — occasionally yielding an empty final page that claims to exist.

Low practical impact at shop volume; worth fixing cheaply by wrapping both reads in one `READ ONLY` transaction (single consistent snapshot).

### AC-09 — Payments are not idempotent (MEDIUM)

Both credit-payment endpoints accept any POST. A double-click, a browser retry after a timeout, or a cashier pressing Save twice creates **two payments**. The server cannot distinguish "retry of the request I already processed" from "a second real payment".

Combined with AC-02, this is how the shop ends up with a customer insisting they paid and a ledger insisting they didn't. Fix: a client-generated `requestId`, unique-indexed, rejected on replay.

### AC-10 — Update paths have no validation and no concurrency control (MEDIUM)

`updateCustomer` / `updateSupplier` / `updateProduct` are blind `UPDATE` writes that skip even the checks their create counterparts perform:
- `createCustomer` rejects non-10-digit phones; `updateCustomer` accepts anything.
- `updateCustomer` accepts empty names (the column is `NOT NULL` but `''` satisfies it).
- No version check, so two open edit forms = last save wins, silently.

### AC-11 — `rollback()` can throw and strand the request (LOW)

`salesControllers.js:61-66`:

```js
}catch(error){
    await connection.rollback();   // if this throws...
    res.status(500).json(...);     // ...this never runs
}finally{
    connection.release();          // connection returned mid-transaction
}
```

If the connection has already died, `rollback` rejects, the handler's promise rejects, no response is sent, and the client hangs until it times out. InnoDB will eventually roll back on disconnect, so no data is *committed* wrongly — but the request never gets an answer.

### AC-12 — `getConnection()` sits outside the try (LOW)

`salesControllers.js:6`, `purchaseControllers.js:6`, `purchaseCreditControllers.js:73`. If the pool is exhausted or the DB is unreachable, the failure escapes the handler's own error handling and is answered by Express's default handler (an HTML stack trace). Cosmetic under normal load; confusing during exactly the incident when you need a clear error.

### AC-13 — Durability is correct per commit, absent per system (HIGH, infrastructure)

Two different things get called "durability":

- **Per-commit durability: correct.** InnoDB with the default `innodb_flush_log_at_trx_commit = 1` fsyncs the redo log before `COMMIT` returns. `createSale` will not lose a committed sale in a power cut.
- **System durability: none.** No backup script, no snapshot, no restore procedure, and — under the Option B decision — a single VM with a single disk hosting both the app and the database. `deleteProduct` hard-deletes. A failed disk, a bad migration, or a `DELETE` mistake is unrecoverable.

This is the one ACID property where the database is doing its job and the deployment is not. It is also the cheapest to fix and the most expensive to skip.

---

## 3. Verdict per property

**Atomicity — 2 critical gaps.** Credit payments are a two-commit money transfer (AC-01). Everything else either uses a transaction or is a single statement. Good news: the scope is small and the fix is mechanical.

**Consistency — 4 gaps.** The sale commits invalid inventory (AC-03), totals are client-authoritative float math with no reconciliation (AC-04), credits have no stored original so they cannot be audited (AC-07), and `isActive` drifts (AC-06). These are *invariant enforcement* problems, not engine problems — InnoDB cannot enforce a rule nobody declared.

**Isolation — 3 gaps.** Concurrent credit payments lose money (AC-02), product edits overwrite sales (AC-05), and payment retries duplicate (AC-09). All three are `SELECT`-then-`UPDATE` patterns without locks or guards.

**Durability — correct in the engine, absent in operations.** AC-13.

### 3.5 What "consistency" takes — the layered answer

Atomicity is a code fix. Consistency is **declared invariants**, and right now the schema declares almost none. A database can only enforce a rule it has been told about; this one has been told about primary keys and foreign keys and nothing else.

There are three layers, and they are complementary — not alternatives:

**Layer 1 — column and table constraints (the database enforces it, for free, forever).**
`CHECK` constraints, `NOT NULL`, and types that cannot express an invalid value. These hold even if someone writes SQL by hand, even if a controller is bypassed, even if a future bug is introduced. This is the layer that is **free to add today and expensive to add later**, because adding a constraint to a table with dirty rows fails — you must clean the data first. The database is empty. Do it now.

**Layer 2 — guards inside the transaction (the application enforces it, with a good error message).**
The stock guard (`AND productQuantity >= ?`), the credit balance guard (`AND saleCreditAmount >= ?`), optimistic version checks. These produce a clean `409` instead of an ugly constraint violation, and they are where correctness and user experience meet.

**Layer 3 — derived-state assertions (something has to read the data back and compare).**
`sale.saleTotalAmount = SUM(sale_item.salePrice * quantity)` and `original = SUM(payments) + remaining` are cross-table invariants. Neither is expressible as a `CHECK`. They belong in the §0 queries, run after every release and monthly thereafter — a wrong total is caught within a month instead of never.

The mistake to avoid is choosing one layer. A `CHECK (productQuantity >= 0)` prevents impossible stock but aborts the whole sale with a raw constraint error; the transaction guard produces "Insufficient stock for Product X". Use the guard for the message, the constraint for the guarantee.

#### Concrete constraints to add while the tables are empty

Precondition: `SELECT VERSION();` must return **8.0.16 or later**. MySQL *parses and silently ignores* `CHECK` constraints before 8.0.16, which is worse than not having them. MariaDB 10.2+ also enforces them.

```sql
-- Quantities and amounts can never be impossible.
-- These are the last line of defence, not the validation message.
ALTER TABLE product
  ADD CONSTRAINT chk_product_qty    CHECK (productQuantity >= 0),
  ADD CONSTRAINT chk_product_prices CHECK (productPurchasingPrice >= 0 AND productSellingPrice >= 0);

ALTER TABLE sale_item
  ADD CONSTRAINT chk_sale_item_qty   CHECK (quantity > 0),
  ADD CONSTRAINT chk_sale_item_price CHECK (salePrice >= 0);

ALTER TABLE purchase_item
  ADD CONSTRAINT chk_purchase_item_qty   CHECK (quantity > 0),
  ADD CONSTRAINT chk_purchase_item_price CHECK (purchasePrice >= 0);

ALTER TABLE sale_credit
  ADD CONSTRAINT chk_sale_credit_amt     CHECK (saleCreditAmount >= 0),
  ADD CONSTRAINT chk_sale_credit_orig    CHECK (saleCreditOriginalAmount >= 0);

ALTER TABLE purchase_credit
  ADD CONSTRAINT chk_purchase_credit_amt CHECK (purchaseCreditAmount >= 0);

ALTER TABLE sale_credit_payment
  ADD CONSTRAINT chk_scp_amt CHECK (saleCreditPaymentAmount > 0);   -- a payment is never zero or negative

ALTER TABLE purchase_credit_payment
  ADD CONSTRAINT chk_pcp_amt CHECK (purchaseCreditPaymentAmount > 0);

ALTER TABLE sale_payment
  ADD CONSTRAINT chk_sale_payment_amt     CHECK (salePaymentAmount >= 0);

ALTER TABLE purchase_payment
  ADD CONSTRAINT chk_purchase_payment_amt CHECK (purchasePaymentAmount >= 0);
```

Why these specifically:

- `chk_scp_amt CHECK (saleCreditPaymentAmount > 0)` alone would have neutralised **AC-01's** worst outcome and **AC-02** entirely — a negative payment is the mechanism by which a balance grows while a payment row claims it shrank.
- `chk_sale_credit_amt CHECK (saleCreditAmount >= 0)` makes the negative-balance state **unrepresentable**, so `AC-02`'s "ledger says 100 remains from 400" corruption cannot be committed even by a concurrent request that slips past the application guard.
- `chk_product_qty CHECK (productQuantity >= 0)` makes the silent oversell of **AC-03** impossible at the storage layer, even though the correct fix is still the guarded `UPDATE`.
- `chk_sale_item_qty CHECK (quantity > 0)` blocks a zero-quantity line item, which currently produces a sale row with no stock movement.

What constraints **cannot** do, and which therefore stay in `PLAN.md` Phase 1:

| Invariant | Enforceable by `CHECK`? | Where it lives |
|---|---|---|
| `productQuantity >= 0` | Yes | Constraint **and** transaction guard (AC-03) |
| `saleCreditAmount >= 0` | Yes | Constraint **and** transaction guard (AC-02) |
| Payment amount `> 0` | Yes | Constraint (AC-01) |
| `saleTotalAmount = SUM(sale_item)` | **No** — cross-table | Server-side computation + §0 query Q1 (AC-04) |
| `original = SUM(payments) + remaining` | **No** — cross-table | Stored original column + §0 query Q3 (AC-07) |
| Stock not oversold under concurrency | **No** — needs locking | Guarded `UPDATE` (AC-03) |
| Same payment not applied twice | **No** — needs identity | `UNIQUE(requestId)` (AC-09) |
| Credit belongs to the sale's customer | **No** — cross-table | Insert path + §0 query Q5 |

That table is the honest answer to "what is the consistency solution": **eight invariants, three are declarable, and the other five need the code fixes already in §4.** No database engine would change those five — which is why the consistency gaps are an argument for correct code, not for a different database.

### 3.6 What the "no data, not live" fact changes

Three things get *smaller*, not bigger:

1. **No reconciliation pass.** Deleted from the work plan. There is nothing to repair.
2. **No backfill for `saleCreditOriginalAmount`** (Step 5 below). The table is empty — the column can be added `NOT NULL` and the handler can populate it from the first sale.
3. **Constraints can be added now.** On an empty table a `CHECK` is a metadata change. On a two-year-old ledger it is a data-cleaning project. This is a one-time discount; take it.

One thing does **not** get smaller: **durability**. A ledger with no rows is worth nothing, but a ledger with one year of rows is worth the business. `AC-13` and `PLAN.md` Phase 4 are unchanged.

The pattern is consistent: **the engine is configured correctly and the application is not using what the engine provides.** No isolation level is ever chosen, no row is ever locked, no invariant is ever declared, and only 3 of 7 mutating paths open a transaction. That is a small, tractable surface — not a reason to change database.

---

## 4. Fix plan

Mapped into [`PLAN.md`](./PLAN.md) Phase 1, ordered by money-at-risk. All are test-first.

### Step 1 — Make credit payments atomic and isolated (AC-01, AC-02) — ~half a day

Replace read-validate-write with a **single guarded decrement**, then insert the payment, all inside one transaction:

```js
const connection = await db.getConnection();
try {
  await connection.beginTransaction();

  // Guard and debit in one statement: no window between check and write,
  // and InnoDB serialises concurrent updates to this row.
  const [result] = await connection.query(
    `UPDATE sale_credit
        SET saleCreditAmount = saleCreditAmount - ?
      WHERE saleCreditId = ? AND saleCreditAmount >= ?`,
    [amount, creditId, amount]
  );

  if (result.affectedRows !== 1) {
    // 0 rows = credit missing OR insufficient balance. Re-read once to
    // distinguish 404 from 409, inside the same transaction.
    const [rows] = await connection.query(
      'SELECT saleCreditAmount FROM sale_credit WHERE saleCreditId = ?', [creditId]
    );
    await connection.rollback();
    if (rows.length === 0) return res.status(404).json({ message: 'Credit not found' });
    return res.status(409).json({ message: 'Payment exceeds remaining balance' });
  }

  await connection.query(
    'INSERT INTO sale_credit_payment (saleCreditPaymentAmount, saleCreditId) VALUES (?, ?)',
    [amount, creditId]
  );
  await connection.commit();
} catch (e) { /* safe rollback */ } finally { connection.release(); }
```

Why this shape is strictly better than adding `SELECT … FOR UPDATE`:

- **One statement** instead of three — nothing to get out of sync.
- The guard lives in the `WHERE`, so the balance can never go negative even if validation is bypassed.
- `affectedRows` is the authoritative answer, not application-side arithmetic.
- InnoDB row locking serialises concurrent requests automatically; the second one sees the updated value and returns 409.

Apply the identical shape to `purchase-credit/:id/payment`, and validate `amount` is a positive number **before** the query.

### Step 2 — Check the stock guard (AC-03) — ~2 hours

```js
const [result] = await connection.query(
  'UPDATE product SET productQuantity = productQuantity - ? WHERE productId = ? AND productQuantity >= ?',
  [item.quantity, item.productId, item.quantity]
);
if (result.affectedRows !== 1) {
  throw new Error(`Insufficient stock for product ${item.productId}`);  // → rollback
}
```

Check the stock for **all** items before inserting any (fail fast with a clear message naming the product), then debit. Rollback already handles the rest. Drop the `isActive` sub-expression from the same UPDATE or recompute it in a separate statement — a column assigned mid-statement reads already-updated values and is a needless trap.

### Step 3 — Make totals server-authoritative (AC-04) — ~2 hours

Stop trusting the client for money. Two options, in preference order:

**Preferred — compute in SQL, in the same transaction:**

```sql
UPDATE sale s
JOIN (SELECT saleId, ROUND(SUM(salePrice * quantity), 2) AS t
      FROM sale_item WHERE saleId = ? GROUP BY saleId) i ON i.saleId = s.saleId
SET s.saleTotalAmount = i.t
WHERE s.saleId = ?;
```

This makes the database the arithmetic authority and removes float drift from the money column.

**Minimum — recompute in JS with cent-safe integer math** (`Math.round(price * 100) * qty`), and add a `CHECK`/reconciliation job that asserts `saleTotalAmount = SUM(items)`.

Either way, reject a `payment.salePaymentAmount > totalAmount` for cash and `credit.saleCreditAmount + downPayment != total` for credit sales.

### Step 4 — Optimistic locking on product edits (AC-05, AC-06) — ~2 hours

The cheapest correct fix that does not add a column: require the editor to submit the quantity it loaded, and use it as a precondition.

```sql
UPDATE product
SET productName=?, ..., productQuantity=?
WHERE productId=? AND productQuantity=?     -- the value the client saw
```

`affectedRows === 0` now means "someone changed this since you opened it" → return 409 and reload the form. If you prefer a cleaner signal, add a `version INT NOT NULL DEFAULT 0` column and `SET version = version + 1 WHERE productId = ? AND version = ?`.

Also recompute `isActive` on this path, or delete the column entirely (it is currently read by nothing — `AUDIT.md` §7).

### Step 5 — Store the original credit amount (AC-07) — ~1 hour, no backfill

```sql
ALTER TABLE sale_credit
  ADD COLUMN saleCreditOriginalAmount DECIMAL(10,2) NOT NULL AFTER saleCreditId,
  ADD CONSTRAINT chk_sale_credit_orig CHECK (saleCreditOriginalAmount >= 0);
```

`NOT NULL` is only safe because the table is empty. On a live ledger this column would start `NULL` and be backfilled from `sale.saleTotalAmount - sale_payment.salePaymentAmount`, with the usual caveat that the reconstruction only works for credits the current sale flow created.

The Step 1 handler sets the original on insert, and every payment then satisfies a checkable identity: `original = SUM(payments) + remaining`. Do the same for `purchase_credit`. **This is the difference between a ledger you can defend to a customer and one you cannot** — with it, `ACID.md` §0 query Q3 becomes a proof rather than a hint.

### Step 6 — Idempotent payments (AC-09) — ~2 hours

Add `sale_credit_payment.requestId CHAR(36) NOT NULL UNIQUE` (and the purchase equivalent). The client sends a UUID per payment attempt; a duplicate key returns the original success response instead of applying the payment twice. Cheaper alternative if you want to defer the schema change: disable the submit button while in flight — that narrows the window but does not close it, because network retries still duplicate.

### Step 7 — Response and read hygiene (AC-08, AC-11, AC-12) — ~half a day

- Wrap paged report queries in `START TRANSACTION READ ONLY` … `COMMIT` so rows and count share one snapshot.
- Wrap `rollback()` in its own try/catch so a dead connection cannot swallow the response.
- Move `getConnection()` inside the `try`, or add the central error middleware from `PLAN.md` Phase 2 so pool failures return JSON.

### Step 8 — Durability (AC-13) — PLAN.md Phase 4, non-negotiable under Option B

Not a code fix. Nightly `mysqldump` off-host, retention, **a tested restore**, and an uptime check. Until a restore has actually been performed into a scratch database and the row counts matched, the system has no proven durability — only a database that fsyncs correctly onto a disk nobody has copied.

---

## 5. Tests that prove each fix

Ten tests. Each is one invariant, each runs against a throwaway database, and each fails on today's code.

| # | Invariant | Proves | Today |
|---|---|---|---|
| T1 | Payment insert + balance update are one unit (fail the UPDATE, assert no payment row survives) | AC-01 | Fails |
| T2 | 2× concurrent 300 against 400 → exactly one 201, one 409, balance 100, payments sum 300 | AC-02 | Fails |
| T3 | Sale of 5 with 3 in stock → 409, and no `sale`/`sale_item`/`sale_payment` row exists | AC-03 | Fails |
| T4 | Sale of 3 items at 0.10 → `saleTotalAmount` equals `SUM(items)` exactly | AC-04 | Fails (float path) |
| T5 | Stale product save does not overwrite a concurrent sale; returns 409 | AC-05 | Fails |
| T6 | Editing quantity recomputes `isActive` (or the column is gone) | AC-06 | Fails |
| T7 | After 3 payments, `original = SUM(payments) + remaining` | AC-07 | Fails (no original) |
| T8 | Same `requestId` posted twice → one payment row | AC-09 | Fails |
| T9 | Report page + count agree under a concurrent insert | AC-08 | Fails |
| T10 | Pool exhaustion returns JSON 503, not an Express HTML stack trace | AC-11, AC-12 | Fails |

The five from `AUDIT.md` §9 overlap with T3, T5, T10 — keep one set, not two.

---

## 6. The one sentence version

The database is doing its job; the code is not using the transaction and locking features it already has — so every fix here is a **small, local change to an existing handler plus a test**, not a redesign and not a new database.

---

## 7. Suggested order of work

```
Step 0  add the CHECK constraints (§3.5)      ← free today, expensive later
T3  stock guard (simplest, proves the pattern)
T1  payment atomicity                        ← highest money risk
T2  payment isolation
T4  server-authoritative totals
T5  optimistic product edit
T7  store original credit amount
T8  idempotency
T9/T10  read and error hygiene
─────────────────────────────────────────────
Phase 4  backup + tested restore             ← the only durability guarantee
          §0 queries as a monthly check      ← the only consistency evidence
```

No reconciliation step precedes Step 1, because the database is empty and the app is not live. Once Phase 1 ships, the §0 queries stop being a diagnostic and become the recurring proof: run them after each release and monthly, and expect zero rows every time. If a future release ever produces a row in Q1, Q2, Q5, Q6 or Q7, that is a regression, and it is repaired in one audited transaction — fixing the code stops new damage but never repairs the rows already written.
