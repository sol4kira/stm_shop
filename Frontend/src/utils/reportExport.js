// Report export helpers. The API caps detail pages at 500 rows, so exports
// walk every page instead of asking for one oversized `limit`.
import { formatDisplayDate } from "./dates.js";

export const EXPORT_PAGE_SIZE = 500;
const DEFAULT_MAX_PAGES = 10000;

export function formatCsvDate(value) {
  if (value === null || value === undefined || value === "") return "";
  const formatted = formatDisplayDate(value);
  return formatted === "—" ? "" : formatted;
}

export async function collectReportRows(
  fetchPage,
  { pageSize = EXPORT_PAGE_SIZE, maxPages = DEFAULT_MAX_PAGES } = {}
) {
  const rows = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const data = await fetchPage(page, pageSize);
    const batch = Array.isArray(data?.rows) ? data.rows : [];
    rows.push(...batch);

    if (batch.length === 0) break;

    const totalPages = Number(data?.totalPages);
    const totalRows = Number(data?.totalRows);
    if (Number.isFinite(totalPages) && totalPages > 0) {
      if (page >= totalPages) break;
    } else if (Number.isFinite(totalRows) && totalRows > 0) {
      if (rows.length >= totalRows) break;
    } else if (batch.length < pageSize) {
      break;
    }
  }
  return rows;
}

export function downloadCsvFile(filename, csvText) {
  if (typeof document === "undefined") return;
  // The BOM keeps Excel from mangling UTF-8 names.
  const blob = new Blob(["\uFEFF", csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
