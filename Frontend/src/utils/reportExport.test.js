import assert from "node:assert/strict";
import test from "node:test";
import { EXPORT_PAGE_SIZE, collectReportRows, formatCsvDate } from "./reportExport.js";

test("formatCsvDate renders DD/MM/YYYY and blanks missing or invalid values", () => {
  assert.equal(formatCsvDate("2026-07-06"), "06/07/2026");
  assert.equal(formatCsvDate("2026-07-06T10:30:00"), "06/07/2026");
  assert.equal(formatCsvDate(new Date(2026, 0, 1)), "01/01/2026");
  assert.equal(formatCsvDate(null), "");
  assert.equal(formatCsvDate(""), "");
  assert.equal(formatCsvDate("not-a-date"), "");
});

test("collectReportRows pages until totalPages is reached", async () => {
  const calls = [];
  const pages = {
    1: { rows: [{ saleId: 1 }, { saleId: 2 }], totalRows: 5, totalPages: 3 },
    2: { rows: [{ saleId: 3 }, { saleId: 4 }], totalRows: 5, totalPages: 3 },
    3: { rows: [{ saleId: 5 }], totalRows: 5, totalPages: 3 },
  };
  const rows = await collectReportRows(async (page, size) => {
    calls.push([page, size]);
    return pages[page];
  });

  assert.deepEqual(rows.map((row) => row.saleId), [1, 2, 3, 4, 5]);
  assert.deepEqual(calls, [
    [1, EXPORT_PAGE_SIZE],
    [2, EXPORT_PAGE_SIZE],
    [3, EXPORT_PAGE_SIZE],
  ]);
  assert.ok(EXPORT_PAGE_SIZE <= 500);
});

test("collectReportRows stops on a short page when totalPages is missing", async () => {
  let calls = 0;
  const rows = await collectReportRows(
    async () => {
      calls += 1;
      return { rows: [{ id: 1 }, { id: 2 }] };
    },
    { pageSize: 3 },
  );
  assert.equal(calls, 1);
  assert.deepEqual(rows, [{ id: 1 }, { id: 2 }]);
});

test("collectReportRows stops when an empty page comes back", async () => {
  const rows = await collectReportRows(async () => ({ rows: [], totalPages: 4 }));
  assert.deepEqual(rows, []);
});

test("collectReportRows propagates fetch errors", async () => {
  await assert.rejects(
    () =>
      collectReportRows(async () => {
        throw new Error("boom");
      }),
    /boom/,
  );
});

test("collectReportRows stops at maxPages as a runaway guard", async () => {
  let calls = 0;
  const rows = await collectReportRows(
    async () => {
      calls += 1;
      return { rows: [{ id: calls }], totalPages: 100 };
    },
    { pageSize: 1, maxPages: 3 },
  );
  assert.equal(calls, 3);
  assert.equal(rows.length, 3);
});
