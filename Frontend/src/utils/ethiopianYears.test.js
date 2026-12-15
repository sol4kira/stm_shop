import assert from "node:assert/strict";
import test from "node:test";
import {
  formatEthiopianDate,
  getCompletedEthiopianYears,
  getEthiopianYearRange,
} from "./ethiopianYears.js";

test("getEthiopianYearRange uses the Ethiopian new year as a half-open GC range", () => {
  const range = getEthiopianYearRange(2018);

  assert.equal(range.startDate, "2025-09-11");
  assert.equal(range.endDateExclusive, "2026-09-11");
  assert.equal(range.endDateInclusive, "2026-09-10");
});

test("getEthiopianYearRange derives leap-transition boundaries without a lookup table", () => {
  const range = getEthiopianYearRange(2016);

  assert.equal(range.startDate, "2023-09-12");
  assert.equal(range.endDateExclusive, "2024-09-11");
  assert.equal(range.endDateInclusive, "2024-09-10");
});

test("getCompletedEthiopianYears excludes the Ethiopian year that is still running", () => {
  const completed = getCompletedEthiopianYears(new Date(2026, 8, 11));

  assert.ok(completed.length > 0);
  assert.equal(completed[0].ethiopianYear, 2018);
  assert.ok(completed.every((year) => year.ethiopianYear < 2019));
});

test("formatEthiopianDate renders a capitalized weekday, Ethiopian day, and Ethiopian year", () => {
  assert.equal(formatEthiopianDate(new Date(2026, 6, 6)), "Mon-29-2018");
});
