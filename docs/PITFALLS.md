# Common Errors Noticed During the Audit

**Status:** observation list, awaiting approval. No code changed.
**Sources:** [`AUDIT.md`](./AUDIT.md), [`ACID.md`](./ACID.md), [`WORKLOAD.md`](./WORKLOAD.md), plus the date-source checks in [`REPORTING.md`](./REPORTING.md). IDs in brackets point back to the detailed write-ups.

This is the "things that keep going wrong here" list. Each entry says what the code does now, why it is risky, and what the fix will be.

## Money and stock

1. **Trusting the client's totals and prices** [F-06, AC-04]. The browser computes amounts and the backend stores them. A wrong or edited total becomes real money. **Fix:** recompute totals on the server from server-owned product prices and quantities; never accept a client total as authoritative.

2. **Credit payment is two separate commits** [AC-01, AC-02]. The payment row is written, then the credit balance is overwritten in another step. A failure between them loses the money trail; two payments at once overwrite each other. **Fix:** one transaction, row lock on the credit row, explicit balance check, and update by increment/decrement rather than overwriting a stale value.

3. **Sales commit even when the stock guard was ignored** [F-01, AC-03]. The code checks stock and then writes anyway. **Fix:** an atomic conditional update (`UPDATE product SET qty = qty - n WHERE id = ? AND qty >= n`) and fail the sale if zero rows changed.

4. **Client-authoritative primary keys** [F-03]. `createCustomer` asks the browser to supply the ID. **Fix:** database-generated IDs; the client never chooses keys.

5. **`isActive` is subtracted from two sides** [AC-06]. Only some writers maintain it, so it drifts. **Fix:** one source of truth and one helper used by every writer.

6. **The original credit amount is destroyed** [AC-07]. After a payment there is no record of what was originally owed. **Fix:** keep `originalAmount`, `paidAmount`, and a payment history table.

7. **Payments are not idempotent** [AC-09]. A double-click or retry can apply twice. **Fix:** `UNIQUE(requestId)` plus transaction on every mutating write; browser guard on top, not instead.

## Reports and data access

8. **`DATE(saleDate)` and unbounded lists** [W-01, W-02]. Wrapping the column in a function prevents index use; list endpoints have no `LIMIT`. **Fix:** half-open range predicates and indexed columns; pagination on every list.

9. **Export asks for 10,000 rows in one call** [W-04]. `Report.jsx` uses `limit=10000`. **Fix:** paginated or streaming export.

10. **Credit pagination points at a route that does not exist** [F-05]. The report calls `report-details` where there is no such endpoint. **Fix:** use an existing route or add the endpoint deliberately.

11. **Split payments duplicate sale/purchase rows** [F-07]. A join multiplies rows. **Fix:** group by sale/purchase id or aggregate payments in a subquery.

12. **Two report queries, two snapshots** [AC-08, W-06]. Totals and detail rows can disagree. **Fix:** one read transaction or one query for both.

13. **Gregorian year for an Ethiopian shop** [R-01/R-02]. `Report.jsx:40-44` uses `new Date(today.getFullYear(), 0, 1)`. **Fix:** `ethiopian_year` lookup and half-open ranges.

14. **A wrong date source was almost trusted.** Nager's holiday feed says Enkutatash is 2024-09-12 / 2028-09-12; Kenat and timeanddate say 2024-09-11 / 2028-09-11. A hand-written Julian-day script produced impossible 367/364-day gaps. **Fix:** seed boundaries from Kenat (`toGC(EC_YEAR,1,1)`), cross-check with timeanddate, and never derive this from memory or a single holiday feed.

## Schema and API hygiene

15. **`CHECK` constraints need MySQL 8.0.16+.** On older versions they are parsed and ignored. **Fix:** verify the VM's MySQL version before relying on constraints; keep application-level validation too.

16. **Hard delete breaks history** [F-08]. Deleting a product fails forever once it is referenced by old sales. **Fix:** soft delete (`deletedAt`) and exclude deleted rows from pickers.

17. **Inconsistent response shapes** [F-09, F-10]. The same resource is returned in different envelopes, and `payment` is singular on only one side. **Fix:** one response envelope and consistent sub-resource names.

18. **Over-strict phone validation** [F-04]. Normal phone numbers are rejected. **Fix:** accept common phone formats and let an empty value mean "not provided".

19. **`rollback()` can throw and `getConnection()` is outside the try** [AC-11, AC-12]. A cleanup failure strands the request or leaks state. **Fix:** get the connection in the `try`, roll back defensively, always release in `finally`.

20. **`VITE_API_URL` has no fallback** (`Frontend/client.js`). A missing build variable silently produces broken URLs. **Fix:** validate the variable at build/start time or provide an explicit safe default for local use.

## UI behavior

21. **Reads on mount instead of on action.** `Dashboard.jsx:40-46` fires five reads immediately; other screens do the same. **Fix:** action-driven reads, no polling, show a last-updated label.

22. **Buttons that can be spammed.** `CustomerCredits.jsx:90,107` has no in-flight guard; `type="close"` at line 99 is not a valid button type. **Fix:** pending state, disabled button, timeout, modal closes only on success, server idempotency.

## The one-sentence version

Most bugs here come from the same habit: **trusting a value or a step that should be owned by the database/transaction** — a client total, a client ID, a second commit, an unchecked stock read, a cached date formula. The remediation keeps those decisions in one place: the database and a verified Ethiopian-year table.
