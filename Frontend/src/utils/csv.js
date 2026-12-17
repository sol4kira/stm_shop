// CSV export helpers. Spreadsheet apps treat cells starting with these
// characters as formulas, so prefix them with an apostrophe before quoting.
const FORMULA_PREFIX = /^[=+\-@\t\r\n]/;

export function sanitizeSpreadsheetValue(value) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") return value;
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

export function escapeCsvCell(value) {
  const safe = sanitizeSpreadsheetValue(value);
  if (typeof safe === "number") return String(safe);

  const text = String(safe);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

export function buildCsv(columns, rows) {
  const lines = [columns.map((column) => escapeCsvCell(column.label)).join(",")];
  for (const row of rows || []) {
    const cells = columns.map((column) => {
      const raw = typeof column.value === "function" ? column.value(row) : row?.[column.value];
      return escapeCsvCell(raw);
    });
    lines.push(cells.join(","));
  }
  return lines.join("\n");
}
