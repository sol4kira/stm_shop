const pad = (value) => String(value).padStart(2, "0");

export function toLocalDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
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
