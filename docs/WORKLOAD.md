# STM Shop — Workload Profile: read-heavy or write-heavy?

**Companion to:** [`AUDIT.md`](./AUDIT.md), [`ACID.md`](./ACID.md), [`PLAN.md`](./PLAN.md)
**Question answered:** what is the actual read/write shape of this application, and does it change any decision?
**Status:** audit only. Nothing changed.

---

## 0. Verdict

**Read-heavy — 31 reads to 13 writes (2.4 : 1) across the API, and heavier still per screen.** The dashboard is 5 reads and 0 writes; the sales screen is 3 reads before it can accept one sale.

But the ratio is not the interesting number, because **this system is not throughput-bound**. It is **payload-bound**. At shop volume the biggest read cost is not how many queries run — it is that several list endpoints return the *entire history, forever*, with no limit and no pagination. That gets slow at year two, not because of the database engine, but because the response grows without bound.

So the accurate summary is:

| Question | Answer |
|---|---|
| Is it read-heavy? | Yes — 70% of routes are reads, and the read screens fire multiple requests per visit |
| Is it read-*bound*? | No — a ten-year ledger is a few hundred thousand rows, which MySQL answers from a cold scan in tens of milliseconds |
| What actually limits it? | Unbounded `SELECT *` list endpoints, one non-sargable date filter, and zero secondary indexes |
| Does this change the database choice? | **No.** It removes the last argument for a different engine — the workload is small and boring |

---

## 1. Measurement

### Route census (44 routes)

| Router | Reads | Writes | Writes are |
|---|---|---|---|
| `customerRouter` | 3 | 3 | POST / PUT / DELETE |
| `supplierRoute` | 3 | 3 | POST / PUT / DELETE |
| `productRoute` | 3 | 3 | POST / PUT / DELETE |
| `saleRoutes` | 5 | 1 | POST `/` (create sale) |
| `purchaseRoute` | 5 | 1 | POST `/` (create purchase) |
| `saleCreditRouter` | 7 | 1 | POST `/:creditId/payment` |
| `purchaseCreditRouter` | 5 | 1 | POST `/:creditId/payment` |
| **Total** | **31 (70%)** | **13 (30%)** | |

Every one of the 13 writes except the four create-a-document paths is a simple single-row edit. The only write with real internal structure is `POST /sales`.

### Per-screen request shape (measured from the frontend source)

| Screen | Requests on load | Notes |
|---|---|---|
| Dashboard | **5 GETs in parallel** | low-stock, sale-credit deadline, purchase-credit deadline, today's sales, today's purchases |
| Sales | 3 GETs | full sale list, full customer list, full product list — then 1 POST to record a sale |
| Purchases | 3 GETs | same shape as Sales |
| Report | 3 GETs | purchase summary, sales summary, total owed; +2 more when comparing two days; +1 per modal page |
| Customers / Suppliers / Products | 1–3 GETs | list + lookup |
| Credits / CustomerCredits / SupplierCredits | 1–5 GETs | list + payment history |

The dashboard is the clearest statement of the shape: **five reads, zero writes, every single time it is opened** — and it is the page the owner leaves open at the counter.

### Statements per write operation

Reads are one query each. Writes are not:

| Operation | Statements | Formula |
|---|---|---|
| `POST /sales`, N line items | **4 + 2N** | INSERT sale, N×(INSERT item + UPDATE product), UPDATE total, INSERT payment, optional INSERT credit |
| `POST /purchase`, N line items | 3 + 2N | same shape |
| `POST /sale-credit/:id/payment` | 4 | SELECT, INSERT, UPDATE — plus the balance arithmetic |
| `PUT /products/:id` | 1 | blind UPDATE |
| `PUT` / `DELETE` on customer, supplier | 1 | blind |

A five-item sale is **14 statements inside one transaction**. Writes are rarer but far more expensive per call — which is exactly the profile where transactional correctness matters more than raw write throughput. That is the same conclusion `ACID.md` reached from the other direction.

---

## 2. What the reads actually cost

### W-01 — Unbounded list endpoints (the real year-two problem)

```js
// salesControllers.js:73 — no WHERE, no LIMIT
SELECT s.saleId, ... FROM sale s LEFT JOIN sale_payment sp ON s.saleId = sp.saleId
```

The same unbounded shape appears in `getAllProducts`, `getCustomer`, `getAllSuppliers`, and `getAllSale`. Every visit to the Sales screen downloads **every sale ever recorded**, joins each one, serialises it to JSON, ships it to the browser, and renders it.

At 20 sales/day this is ~7,000 rows after one year and ~35,000 after five. The query stays fast; the **response body and the React render do not**. This is the first thing that will feel slow, and it is not a database problem — it is a missing `LIMIT` and a missing date filter.

**Fix:** paginate `getAllSale`, and default both list screens to a recent window (e.g. last 90 days) with an explicit "show all" escape. `getAllProducts` is fine at a few hundred SKUs, but give it the same treatment for consistency.

### W-02 — `DATE(saleDate)` makes the date index unusable (HIGH)

```sql
WHERE DATE(saleDate) = CURDATE()              -- salesControllers.js:132
WHERE DATE(saleDate) BETWEEN ? AND ?          -- salesControllers.js:148, 167
```

Wrapping the column in a function makes the predicate **non-sargable**: MySQL must evaluate `DATE()` for every row, so no index on `saleDate` can ever be used. This is on the dashboard's hot path and on every report.

**Fix — one-line, and it must happen before any index is added:**

```sql
WHERE saleDate >= ? AND saleDate < ? + INTERVAL 1 DAY
```

Then `CREATE INDEX idx_sale_date ON sale(saleDate)` becomes usable. Same pattern for `purchase.purchaseDate`, `sale_credit.saleCreditDueDate`.

### W-03 — No secondary indexes beyond primary keys and FK constraints (MEDIUM)

`schema.sql` declares **zero** `INDEX` or `KEY` clauses. MySQL auto-creates indexes for the eight foreign keys, so joins are not catastrophic — but every date range, every `productQuantity < 10`, every `saleCreditAmount > 0` is a full table scan.

Honest assessment: at this data volume a full scan of 7,000 rows is ~5ms. **This is a shape problem, not an emergency.** The indexes cost nothing to add and prevent the problem from ever becoming real:

```sql
CREATE INDEX idx_sale_date          ON sale(saleDate);
CREATE INDEX idx_purchase_date      ON purchase(purchaseDate);
CREATE INDEX idx_sale_credit_due    ON sale_credit(saleCreditAmount, saleCreditDueDate);
CREATE INDEX idx_purchase_credit_due ON purchase_credit(purchaseCreditAmount, purchaseCreditDueDate);
CREATE INDEX idx_product_qty        ON product(productQuantity);
```

### W-04 — Report exports request 10,000 rows in one call (MEDIUM)

```js
// Report.jsx:129
.../report-details?from=${activeFrom}&to=${activeTo}&page=1&limit=10000
```

On a month range this is reasonable. On a multi-year range it is a synchronous multi-megabyte download that blocks the tab and can time out the request. Cap the export (e.g. one year per file) or stream it.

### W-05 — `SELECT *` on every list and lookup (LOW here, MEDIUM later)

`SELECT * FROM customer`, `SELECT * FROM product`, `SELECT * FROM sale_item WHERE saleId = ?`. Selects columns that no caller reads (`productDescription`, `color`) and couples the JSON contract to the table shape. Low impact now; it becomes a real cost the moment a large text column is added.

### W-06 — Two queries per paginated report, different snapshots (MEDIUM → already `AC-08`)

Page query + `COUNT(*)` in autocommit. A concurrent insert between them makes `totalPages` disagree with `rows`. Cheap fix: one `READ ONLY` transaction around both.

---

## 3. Data volume projection

At a busy family shop — say 20 sales/day, 300 trading days/year, three line items per sale:

| Table | Rows/year | 5 years | 10 years |
|---|---|---|---|
| `sale` | 6,000 | 30,000 | 60,000 |
| `sale_item` | 18,000 | 90,000 | 180,000 |
| `sale_payment` | 6,000 | 30,000 | 60,000 |
| `purchase` + items | ~3,000 | 15,000 | 30,000 |
| `sale_credit` / payments | ~1,500 | 7,500 | 15,000 |
| **Total** | **~35,000** | **~175,000** | **~350,000** |

**350,000 rows after a decade of trading.** This is the single most useful number in this document: it means no decision in this project should be made on the basis of database throughput. Caching layers, read replicas, connection-pool tuning, and a change of engine are all premature here by an order of magnitude. The only volume problem is the one in W-01 — what gets *shipped to the browser*, not what the engine scans.

---

## 4. What the read-heavy shape means for each open decision

**Database choice — reinforces Option B, does not change it.** A read-heavy ratio usually argues *for* a managed read-optimised service. Here the absolute volume (35k rows/year) makes that argument meaningless. The ratio also mildly favours co-locating app and DB on one VM, because reads dominate and every one of them becomes a loopback call instead of a network round trip. Nothing in this profile argues for leaving MySQL.

**Consistency — this is the part that matters.** Because the app is read-heavy, **consistency defects are displayed far more often than they are written.** A wrong `saleTotalAmount` is written once and read by the owner on the dashboard, in the report, and in the export — dozens of times. The `AC-04`/`AC-07` bugs therefore surface as "the report doesn't add up", which is the symptom users actually report, and it will be attributed to the database rather than to the code. See `ACID.md` §4 for the fix.

**Backups — unchanged and still mandatory.** Read-heavy means the data is read constantly and written rarely. That makes an unrecoverable loss *more* damaging per unit of work lost, not less: the reads are the business.

**Pool size — one connection is nearly enough.** With 2–3 concurrent users and sub-10ms queries, the default `mysql2` pool is already generous. Do not tune it; do not add a cache.

---

## 5. Ranked work items

Ordered by what the owner will actually notice, not by theoretical severity.

| # | Item | Effort | Payoff |
|---|---|---|---|
| 1 | Paginate `getAllSale`; default Sales screen to a recent window (W-01) | 2h | Prevents the first noticeable slowdown, at year ~2 |
| 2 | Rewrite `DATE(col)` predicates to ranges, then add the five indexes (W-02, W-03) | 2h | Makes every dashboard load and report index-backed |
| 3 | Cap the report export range (W-04) | 1h | Prevents a hung tab on a multi-year export |
| 4 | Wrap paged report reads in one `READ ONLY` transaction (W-06 / AC-08) | 1h | Correct page counts under concurrent sales |
| 5 | Replace `SELECT *` with explicit columns (W-05) | 1h | Stable JSON contract, smaller payloads |

Total: **about one day**, and none of it touches a controller's logic — which is why it belongs *after* Phase 1 (money and stock), not before. Fixing response shape while the arithmetic is still wrong is optimising the delivery of a wrong answer.

---

## 6. One sentence

**It is read-heavy, but the reads are small — so the correct response is to bound the payload and index the dates, not to change the engine, add a cache, or reconsider the database.**
