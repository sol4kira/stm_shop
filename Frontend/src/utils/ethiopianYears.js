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
const pad = (value) => String(value).padStart(2, "0");

function toDateKey({ year, month, day }) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function localDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDateKey(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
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

function clampRangeToToday(range, todayKey) {
  const isRunning = range.startDate <= todayKey && todayKey < range.endDateExclusive;
  if (!isRunning) return range;

  const endDateExclusive = shiftDateKey(todayKey, 1);
  return {
    ...range,
    endDate: endDateExclusive,
    endDateExclusive,
    endDateInclusive: todayKey,
    label: `${range.ethiopianYear} (${formatGregorianDate(range.startDate)} - ${formatGregorianDate(todayKey)} GC)`,
  };
}

/**
 * Builds the Ethiopian year choices from the shop's first transaction through
 * the current year, with the running year ending at today rather than at the
 * next Ethiopian new year.
 */
export function getEthiopianYearOptions(earliestDateKey, today = new Date()) {
  const todayKey = localDateKey(today);
  const currentYear = getEthiopianToday(today).year;
  const earliestDate = typeof earliestDateKey === "string" ? parseDateKey(earliestDateKey) : null;
  const earliestYear = earliestDate ? getEthiopianToday(earliestDate).year : currentYear;
  const firstYear = Math.min(earliestYear, currentYear);
  const years = [];

  for (let ethiopianYear = currentYear; ethiopianYear >= firstYear; ethiopianYear -= 1) {
    years.push(clampRangeToToday(getEthiopianYearRange(ethiopianYear), todayKey));
  }

  return years;
}
