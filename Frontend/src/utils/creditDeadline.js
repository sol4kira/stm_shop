// Credit due dates arrive as MySQL DATE (usually a Date object, sometimes a
// "YYYY-MM-DD" string). They are calendar facts, not timestamps, so all math
// happens on local calendar days.

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toLocalDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "string") {
    const plainDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (plainDate) {
      const [, year, month, day] = plainDate;
      return new Date(Number(year), Number(month) - 1, Number(day));
    }
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function startOfLocalDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function getDaysUntilDue(dueDate, now = new Date()) {
  const due = toLocalDate(dueDate);
  const today = toLocalDate(now);
  if (!due || !today) return null;
  // Rounding absorbs daylight-saving shifts, which are not full days.
  return Math.round((startOfLocalDay(due) - startOfLocalDay(today)) / MS_PER_DAY);
}

export function formatDueLabel(days) {
  if (days === null || days === undefined) return "—";
  if (days < 0) {
    const overdueBy = Math.abs(days);
    return `Overdue by ${overdueBy} ${overdueBy === 1 ? "day" : "days"}`;
  }
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due in ${days} days`;
}

export function getDueSeverity(days) {
  if (days === null || days === undefined) return "later";
  if (days < 0) return "overdue";
  if (days <= 3) return "soon";
  return "later";
}

// Formatted from local calendar parts so a date-only value never shifts a day.
export function formatDueDate(value, locale = "en-US") {
  const due = toLocalDate(value);
  if (!due) return "—";
  return due.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function summarizeCredits(list, dateField, amountField, now = new Date()) {
  if (!Array.isArray(list)) return null;
  let totalAmount = 0;
  let overdueCount = 0;
  let dueSoonCount = 0;

  for (const item of list) {
    totalAmount += Number(item?.[amountField]) || 0;
    const severity = getDueSeverity(getDaysUntilDue(item?.[dateField], now));
    if (severity === "overdue") overdueCount += 1;
    else if (severity === "soon") dueSoonCount += 1;
  }

  return {
    totalAmount: Math.round(totalAmount * 100) / 100,
    count: list.length,
    overdueCount,
    dueSoonCount,
  };
}
