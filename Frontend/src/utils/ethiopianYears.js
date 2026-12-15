import Kenat from "kenat";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const GREGORIAN_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const DEFAULT_YEAR_LOOKBACK = 30;

const pad = (value) => String(value).padStart(2, "0");

function toDateKey({ year, month, day }) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function localDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatGregorianDate(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return `${GREGORIAN_MONTHS[month - 1]} ${day}, ${year}`;
}

export function getEthiopianToday(date = new Date()) {
  return new Kenat(date).getEthiopian();
}

export function formatEthiopianDate(date = new Date()) {
  const kenat = new Kenat(date);
  const { year, day } = kenat.getEthiopian();
  const weekday = WEEKDAY_LABELS[kenat.weekday()];

  return `${weekday}-${day}-${year}`;
}

/**
 * Builds one Ethiopian reporting year as a half-open Gregorian range.
 * Boundaries come from kenat, so Sep 11 start dates and leap-transition
 * start dates are derived rather than stored.
 */
export function getEthiopianYearRange(ethiopianYear) {
  const startDate = toDateKey(new Kenat({ year: ethiopianYear, month: 1, day: 1 }).getGregorian());
  const endDateExclusive = toDateKey(
    new Kenat({ year: Number(ethiopianYear) + 1, month: 1, day: 1 }).getGregorian(),
  );
  const endDateInclusive = shiftDateKey(endDateExclusive, -1);

  return {
    ethiopianYear,
    startDate,
    endDate: endDateExclusive,
    endDateExclusive,
    endDateInclusive,
    label: `${ethiopianYear} (${formatGregorianDate(startDate)} - ${formatGregorianDate(endDateInclusive)} GC)`,
  };
}

function shiftDateKey(dateKey, amount) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + amount));
  return toDateKey({
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  });
}

export function getCompletedEthiopianYears(today = new Date(), lookback = DEFAULT_YEAR_LOOKBACK) {
  const currentYear = getEthiopianToday(today).year;
  const todayKey = localDateKey(today);
  const count = Math.max(1, Number(lookback) || DEFAULT_YEAR_LOOKBACK);
  const years = [];

  for (let ethiopianYear = currentYear; ethiopianYear > currentYear - count; ethiopianYear -= 1) {
    const range = getEthiopianYearRange(ethiopianYear);
    if (range.endDateExclusive <= todayKey) {
      years.push(range);
    }
  }

  return years;
}
