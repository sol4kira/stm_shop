import assert from "node:assert/strict";
import test from "node:test";
import {
  formatReportDateRange,
  getAutoApplyCustomRange,
  getReportDateRange,
  toIsoDate,
  toLocalDateKey,
} from "./reportDates.js";

test("toLocalDateKey uses calendar date components instead of UTC serialization", () => {
  assert.equal(toLocalDateKey(new Date(2026, 6, 6)), "2026-07-06");
});

test("getReportDateRange returns local today boundaries", () => {
  assert.deepEqual(getReportDateRange("today", new Date(2026, 6, 6)), {
    from: "2026-07-06",
    to: "2026-07-06",
  });
});

test("getReportDateRange starts the week on local Monday", () => {
  assert.deepEqual(getReportDateRange("thisWeek", new Date(2026, 6, 5)), {
    from: "2026-06-29",
    to: "2026-07-05",
  });
});

test("getReportDateRange starts the month on the local first day", () => {
  assert.deepEqual(getReportDateRange("thisMonth", new Date(2026, 6, 6)), {
    from: "2026-07-01",
    to: "2026-07-06",
  });
});

test("toIsoDate converts local Date values and validates date-only strings", () => {
  assert.equal(toIsoDate(new Date(2026, 6, 6)), "2026-07-06");
  assert.equal(toIsoDate("2026-07-06"), "2026-07-06");
  assert.equal(toIsoDate(""), "");
  assert.equal(toIsoDate(null), "");
  assert.equal(toIsoDate(new Date("not-a-date")), "");
  assert.equal(toIsoDate("2026-02-31"), "");
  assert.equal(toIsoDate("2026-13-01"), "");
});

test("getAutoApplyCustomRange requires two valid dates in chronological order", () => {
  assert.deepEqual(
    getAutoApplyCustomRange(new Date(2026, 6, 1), new Date(2026, 6, 6)),
    { from: "2026-07-01", to: "2026-07-06" }
  );
  assert.deepEqual(getAutoApplyCustomRange("2026-07-06", "2026-07-06"), {
    from: "2026-07-06",
    to: "2026-07-06",
  });
  assert.equal(getAutoApplyCustomRange("2026-07-06", "2026-07-01"), null);
  assert.equal(getAutoApplyCustomRange("2026-07-01", null), null);
  assert.equal(getAutoApplyCustomRange(null, null), null);
  assert.equal(getAutoApplyCustomRange("2026-02-31", "2026-03-01"), null);
});

test("formatReportDateRange renders DD/MM/YYYY labels and en dash ranges", () => {
  assert.equal(formatReportDateRange("2026-07-06", "2026-07-06"), "06/07/2026");
  assert.equal(
    formatReportDateRange("2026-07-01", "2026-07-06"),
    "01/07/2026 – 06/07/2026"
  );
  assert.equal(formatReportDateRange(new Date(2026, 6, 1), new Date(2026, 6, 6)), "01/07/2026 – 06/07/2026");
  assert.equal(formatReportDateRange("", "2026-07-06"), "");
  assert.equal(formatReportDateRange("not-a-date", "2026-07-06"), "");
});
