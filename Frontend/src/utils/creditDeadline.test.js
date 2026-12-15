import assert from "node:assert/strict";
import test from "node:test";
import {
  formatDueDate,
  formatDueLabel,
  getDaysUntilDue,
  getDueSeverity,
  summarizeCredits,
} from "./creditDeadline.js";

test("getDaysUntilDue counts local calendar days, not elapsed milliseconds", () => {
  assert.equal(getDaysUntilDue("2026-07-09", new Date(2026, 6, 6, 23, 30)), 3);
});

test("getDaysUntilDue returns negative days for an overdue credit", () => {
  assert.equal(getDaysUntilDue("2026-07-04", new Date(2026, 6, 6, 1, 0)), -2);
});

test("getDaysUntilDue returns null when the due date is missing or invalid", () => {
  assert.equal(getDaysUntilDue(null), null);
  assert.equal(getDaysUntilDue(""), null);
  assert.equal(getDaysUntilDue("not-a-date", new Date(2026, 6, 6)), null);
});

test("formatDueLabel speaks in human terms", () => {
  assert.equal(formatDueLabel(0), "Due today");
  assert.equal(formatDueLabel(1), "Due tomorrow");
  assert.equal(formatDueLabel(3), "Due in 3 days");
  assert.equal(formatDueLabel(-2), "Overdue by 2 days");
  assert.equal(formatDueLabel(null), "—");
});

test("getDueSeverity separates overdue, soon, and later", () => {
  assert.equal(getDueSeverity(-1), "overdue");
  assert.equal(getDueSeverity(0), "soon");
  assert.equal(getDueSeverity(3), "soon");
  assert.equal(getDueSeverity(4), "later");
  assert.equal(getDueSeverity(null), "later");
});

test("formatDueDate formats the calendar day without a timezone shift", () => {
  assert.equal(formatDueDate("2026-07-06"), "Jul 6, 2026");
  assert.equal(formatDueDate(new Date(2026, 6, 6)), "Jul 6, 2026");
  assert.equal(formatDueDate(null), "—");
  assert.equal(formatDueDate("not-a-date"), "—");
});

test("summarizeCredits returns null before data is loaded", () => {
  assert.equal(summarizeCredits(null, "dueDate", "amount"), null);
});

test("summarizeCredits totals remaining balances and counts overdue and due-soon items", () => {
  const now = new Date(2026, 6, 6);
  const summary = summarizeCredits(
    [
      { dueDate: "2026-07-04", amount: "1200.50" },
      { dueDate: "2026-07-06", amount: 300 },
      { dueDate: "2026-07-15", amount: 499.5 },
    ],
    "dueDate",
    "amount",
    now
  );

  assert.deepEqual(summary, {
    totalAmount: 2000,
    count: 3,
    overdueCount: 1,
    dueSoonCount: 1,
  });
});
