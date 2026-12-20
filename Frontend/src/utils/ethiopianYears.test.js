import assert from "node:assert/strict";
import test from "node:test";
import {
  formatEthiopianDate,
  getEthiopianYearOptions,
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

test("getEthiopianYearOptions includes the running year capped at today", () => {
  const options = getEthiopianYearOptions(null, new Date(2026, 11, 16));

  assert.equal(options[0].ethiopianYear, 2019);
  assert.equal(options[0].startDate, "2026-09-11");
  assert.equal(options[0].endDateInclusive, "2026-12-16");
  assert.equal(options[0].endDateExclusive, "2026-12-17");
});

test("getEthiopianYearOptions starts at the year of the earliest transaction", () => {
  const options = getEthiopianYearOptions("2025-09-11", new Date(2026, 11, 16));

  assert.deepEqual(
    options.map((year) => year.ethiopianYear),
    [2019, 2018]
  );
  assert.equal(options[1].endDateInclusive, "2026-09-10");
});

test("formatEthiopianDate renders an Ethiopian day/month/year date", () => {
  assert.equal(formatEthiopianDate(new Date(2026, 6, 6)), "29/10/2018");
  assert.equal(formatEthiopianDate(new Date(2025, 8, 11)), "01/01/2018");
});
