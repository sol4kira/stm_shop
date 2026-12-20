// Calendar-date formatter for display across the app. Date-only values are
// parsed as local calendar dates so a timezone offset never shifts the day.

const EMPTY_DATE = "—";
const pad = (value) => String(value).padStart(2, "0");

function toLocalDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;

    // Plain calendar dates, ISO datetimes without a zone, and MySQL datetimes
    // all describe a local calendar day; parse the parts directly.
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(
      trimmed
    );
    if (match) {
      const [, year, month, day, hours = "0", minutes = "0", seconds = "0"] = match;
      const date = new Date(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hours),
        Number(minutes),
        Number(seconds)
      );
      if (
        date.getFullYear() !== Number(year) ||
        date.getMonth() !== Number(month) - 1 ||
        date.getDate() !== Number(day) ||
        date.getHours() !== Number(hours) ||
        date.getMinutes() !== Number(minutes) ||
        date.getSeconds() !== Number(seconds)
      ) {
        return null;
      }
      return date;
    }

    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

export function formatDisplayDate(value) {
  const date = toLocalDate(value);
  if (!date) return EMPTY_DATE;
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

// YYYY-MM-DD for date inputs, built from local calendar parts so "today"
// never shifts to the previous/next day through a UTC conversion.
export function todayIsoDate(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
