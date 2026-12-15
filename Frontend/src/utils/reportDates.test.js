import assert from "node:assert/strict";
import test from "node:test";
import { getReportDateRange, toLocalDateKey } from "./reportDates.js";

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
