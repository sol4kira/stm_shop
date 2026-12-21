import { formatDisplayDate } from "./dates.js";

const pad = (value) => String(value).padStart(2, "0");

export function toLocalDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toIsoDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : toLocalDateKey(value);
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!match) return "";
    const [, year, month, day] = match;
    const date = new Date(Number(year), Number(month) - 1, Number(day));
    if (
      date.getFullYear() !== Number(year) ||
      date.getMonth() !== Number(month) - 1 ||
      date.getDate() !== Number(day)
    ) {
      return "";
    }
    return trimmed;
  }

  return "";
}

export function getReportDateRange(filterType, today = new Date()) {
  const to = toLocalDateKey(today);
  let from = to;

  if (filterType === "thisWeek") {
    const dayOfWeek = today.getDay();
    const monday = new Date(today);
    monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
    from = toLocalDateKey(monday);
  } else if (filterType === "thisMonth") {
    from = toLocalDateKey(new Date(today.getFullYear(), today.getMonth(), 1));
  }

  return { from, to };
}

export function getAutoApplyCustomRange(from, to) {
  const fromIso = toIsoDate(from);
  const toIso = toIsoDate(to);
  if (!fromIso || !toIso || fromIso > toIso) return null;
  return { from: fromIso, to: toIso };
}

export function formatReportDateRange(from, to) {
  const fromIso = toIsoDate(from);
  const toIso = toIsoDate(to);
  if (!fromIso || !toIso) return "";
  const start = formatDisplayDate(fromIso);
  if (fromIso === toIso) return start;
  return `${start} – ${formatDisplayDate(toIso)}`;
}
