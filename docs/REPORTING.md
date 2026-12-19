# Ethiopian-Year Reporting Design

**Status:** proposed, awaiting approval. No code changed.
**Related:** [`PLAN.md`](./PLAN.md) §0.8–0.9 and §5.8–5.9, [`WORKLOAD.md`](./WORKLOAD.md) W-02/W-04, [`ACID.md`](./ACID.md) AC-08, [`PITFALLS.md`](./PITFALLS.md).

## 1. The rule in plain language

A yearly report covers one Ethiopian year: **usually Sep 11 – Sep 10**. In the years where the Ethiopian leap day shifts the boundary, it is **Sep 12 – Sep 11**. The rule is not "always Sep 11": the exact boundaries are stored as rows in a small `ethiopian_year` table, and SQL looks the year up there.

That avoids two mistakes at once:

- Gregorian `YEAR(saleDate)` groups by Jan–Dec, which is the wrong reporting year for this shop.
- A hand-calculated "Sep 11 every year" rule silently moves sales on the leap day into the wrong report.

## 2. Source of truth for the boundaries

The user directed me to <https://kenat.et/doc> for Ethiopian dates. I used `kenat@4.0.3`, whose documented conversion API is `toEC` / `toGC` (<https://kenat.et/doc>, <https://kenat.et/doc/usage>). Enkutatash is Ethiopian month 1, day 1, so `toGC(EC_YEAR, 1, 1)` gives the inclusive start of that Ethiopian year.

Command used (ran in an isolated temp folder, not in the app):

```js
import { toGC } from 'kenat'
for (const y of [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022]) {
  console.log(y, toGC(y, 1, 1))
}
```

Cross-check: `timeanddate.com/holidays/ethiopia/{year}` agrees with Kenat on the disputed dates — 2023-09-12, 2024-09-11, 2027-09-12, 2028-09-11.

**Important discrepancy:** the Nager public-holiday feed (`date.nager.at/api/v3/PublicHolidays/{year}/ET`) returned `2024-09-12` and `2028-09-12` for Enkutatash. I did **not** use it to build the table; it is the outlier against both Kenat and timeanddate. An earlier hand-written Julian-day script also produced impossible 367/364-day gaps, so it was discarded too. This is recorded in [`PITFALLS.md`](./PITFALLS.md) so nobody "corrects" the seed rows back to the feed values.

## 3. Seed rows

Store half-open ranges: `[startDate, endDateExclusive)`. The next year's start is the current year's exclusive end.

| `ethiopianYear` | `startDate` (inclusive) | `endDate` (exclusive) | Human label |
| ---: | --- | --- | --- |
| 2015 | 2022-09-11 | 2023-09-12 | Sep 11 2022 – Sep 11 2023 |
| 2016 | 2023-09-12 | 2024-09-11 | Sep 12 2023 – Sep 11 2024 |
| 2017 | 2024-09-11 | 2025-09-11 | Sep 11 2024 – Sep 10 2025 |
| 2018 | 2025-09-11 | 2026-09-11 | Sep 11 2025 – Sep 10 2026 |
| 2019 | 2026-09-11 | 2027-09-12 | Sep 11 2026 – Sep 11 2027 |
| 2020 | 2027-09-12 | 2028-09-11 | Sep 12 2027 – Sep 10 2028 |
| 2021 | 2028-09-11 | 2029-09-11 | Sep 11 2028 – Sep 10 2029 |

For reference, EC 2014 starts 2021-09-11 and EC 2022 starts 2029-09-11. Seed only what the selector needs; do not backfill years with no data.

## 4. Query shape

```sql
SELECT ...
FROM sale
WHERE saleDate >= :startDate
  AND saleDate <  :endDate;
```

- No `YEAR()`, no `DATE_FORMAT`, no `DATE(saleDate)` in the yearly filter. `DATE()` on a column also defeats the date index (W-02).
- If a date column becomes `DATETIME`, the same predicate still works: `< '2023-09-12'` includes everything through `2023-09-11 23:59:59`.
- Add the `ethiopian_year` lookup once per report request, not once per sale row.
- Totals and detail rows must come from the same snapshot (AC-08): one query or one read transaction, not two unrelated requests.

## 5. Selector behavior

- Show a year only when `endDate < CURDATE()` — an unfinished year is not a completed yearly report. For today/week/month, keep the existing custom date filters.
- Default label: Ethiopian year number first (e.g. `2018`), GC span as a small subtitle (`Sep 11 2025 – Sep 10 2026`). This is the current default in [`PLAN.md`](./PLAN.md); confirm before implementation.
- Human-facing copy says "Sep 11 – Sep 10" and notes that leap-transition years start on Sep 12. Do not hide the exception.
- `Report.jsx` currently builds "This Year" from `new Date(today.getFullYear(), 0, 1)` (Gregorian). Replace with the table-driven selector; keep Today / This Week / This Month as separate filters.

## 6. Exports and pagination

- Remove `limit=10000` from the export call in `Report.jsx` (W-04). Export through a paginated or streaming endpoint instead of one giant response.
- The customer-credit report currently points at a `report-details` route that does not exist; point it at an existing route or add the route deliberately (F-05).
- Every list endpoint gets a bounded `LIMIT` with pagination (W-01).

## 7. Acceptance criteria for Phase 5

1. A sale on `startDate` appears in the report; a sale on `endDate` does not.
2. Tests cover EC 2015, 2016 and 2019, including the Sep 12 start/end cases.
3. No yearly-report SQL contains `YEAR()`, `DATE_FORMAT` or `DATE(saleDate)`.
4. The selector omits the current unfinished Ethiopian year.
5. Report totals and report details agree because they were read from one snapshot.
6. Export no longer requests 10,000 rows in a single call.
