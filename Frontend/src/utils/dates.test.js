import assert from "node:assert/strict";
import test from "node:test";
import { formatDisplayDate, todayIsoDate } from "./dates.js";

test("formatDisplayDate renders a plain YYYY-MM-DD key without a timezone shift", () => {
  assert.equal(formatDisplayDate("2026-07-06"), "06/07/2026");
  assert.equal(formatDisplayDate("2026-01-01"), "01/01/2026");
});

test("formatDisplayDate renders Date objects from their local calendar parts", () => {
  assert.equal(formatDisplayDate(new Date(2026, 6, 6)), "06/07/2026");
  assert.equal(formatDisplayDate(new Date(2026, 0, 1)), "01/01/2026");
});

test("formatDisplayDate renders ISO and SQL datetime strings as their calendar day", () => {
  assert.equal(formatDisplayDate("2026-07-06T10:30:00"), "06/07/2026");
  assert.equal(formatDisplayDate("2026-07-06 10:30:00"), "06/07/2026");
});

test("formatDisplayDate returns an em dash for blank or invalid values", () => {
  assert.equal(formatDisplayDate(""), "—");
  assert.equal(formatDisplayDate("   "), "—");
  assert.equal(formatDisplayDate(null), "—");
  assert.equal(formatDisplayDate(undefined), "—");
  assert.equal(formatDisplayDate("not-a-date"), "—");
  assert.equal(formatDisplayDate(new Date("not-a-date")), "—");
});

test("formatDisplayDate rejects impossible calendar dates", () => {
  assert.equal(formatDisplayDate("2026-02-31"), "—");
  assert.equal(formatDisplayDate("2026-13-01"), "—");
});

test("todayIsoDate returns the local calendar day, padded for form inputs", () => {
  assert.equal(todayIsoDate(new Date(2026, 0, 5, 23, 30)), "2026-01-05");
  assert.equal(todayIsoDate(new Date(2026, 11, 31, 0, 1)), "2026-12-31");
});
