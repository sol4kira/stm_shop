import { useEffect, useMemo, useRef, useState } from "react";
import report from "./report.module.css";
import {
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Wallet,
  ChevronDown,
  RefreshCw,
} from "lucide-react";
import { DatePickerInput } from "@mantine/dates";
import "@mantine/core/styles.css";
import "@mantine/dates/styles.css";
import { FaTimes } from "react-icons/fa";
import { API_URL } from "../../client";
import { requestJson } from "../api/request";
import { useDialog } from "../hooks/useDialog";
import { formatDisplayDate } from "../utils/dates";
import { getEthiopianYearOptions } from "../utils/ethiopianYears";
import {
  formatReportDateRange,
  getAutoApplyCustomRange,
  getReportDateRange,
  toIsoDate,
} from "../utils/reportDates";
import { formatMoney } from "../utils/money";
import { buildCsv } from "../utils/csv";
import { getSalePaymentStatus } from "../utils/saleStatus";
import { collectReportRows, downloadCsvFile, formatCsvDate } from "../utils/reportExport";
import toast from "react-hot-toast";

const PRESET_FILTERS = [
  { key: "today", label: "Daily" },
  { key: "thisWeek", label: "Weekly" },
  { key: "thisMonth", label: "Monthly" },
];

const datePopoverProps = { position: "bottom-start", withinPortal: true };
// Keep calendar clicks inside the custom-range panel so outside-click closing
// does not treat the date picker popover as an outside click.
const filterDatePopoverProps = { position: "bottom-start", withinPortal: false };

const SALES_EXPORT_COLUMNS = [
  { label: "Sale ID", value: "saleId" },
  { label: "Customer name", value: (row) => row.customerName || "Walk-in" },
  { label: "Date", value: (row) => formatCsvDate(row.saleDate) },
  { label: "Total amount", value: "saleTotalAmount" },
  { label: "Payment type", value: "salePaymentType" },
  { label: "Payment status", value: (row) => getSalePaymentStatus(row) },
];

const PURCHASE_EXPORT_COLUMNS = [
  { label: "Purchase ID", value: "purchaseId" },
  { label: "Supplier name", value: (row) => row.supplierName || "" },
  { label: "Date", value: (row) => formatCsvDate(row.purchaseDate) },
  { label: "Total amount", value: "purchaseTotalAmount" },
  { label: "Payment type", value: "purchasePaymentType" },
];

function formatRecordCount(value) {
  const count = Number(value) || 0;
  return count === 1 ? "1 record" : `${count} records`;
}

function formatFilterLabel(filter) {
  if (filter === "today") return "Daily";
  if (filter === "thisWeek") return "Weekly";
  if (filter === "thisMonth") return "Monthly";
  if (filter === "ethiopianYear") return "Ethiopian year";
  if (filter === "custom") return "Custom range";
  return filter;
}

// One card shape for all metrics so spacing, type scale and hit areas stay identical.
function MetricCard({ icon: Icon, label, value, meta, primary = false, onClick, disabled = false }) {
  const className = [report.metricCard, primary ? report.metricCardPrimary : ""]
    .filter(Boolean)
    .join(" ");

  const body = (
    <>
      <span className={report.metricLabel}>
        <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
        {label}
      </span>
      <span className={report.metricValue}>{value}</span>
      <span className={report.metricMeta}>{meta}</span>
    </>
  );

  if (!onClick) {
    return <div className={className}>{body}</div>;
  }

  return (
    <button type="button" className={className} onClick={onClick} disabled={disabled}>
      {body}
    </button>
  );
}

function Report() {
  const initialRange = useMemo(() => getReportDateRange("today"), []);
  const [earliestTransactionDate, setEarliestTransactionDate] = useState(null);
  const ethiopianYears = useMemo(
    () => getEthiopianYearOptions(earliestTransactionDate, new Date()),
    [earliestTransactionDate]
  );
  const [purchaseSummary, setPurchaseSummary] = useState({});
  const [salesSummary, setSalesSummary] = useState({});
  const [fromDate, setFromDate] = useState(null);
  const [toDate, setToDate] = useState(null);
  const [activeFrom, setActiveFrom] = useState(initialRange.from);
  const [activeTo, setActiveTo] = useState(initialRange.to);
  const [activeEndExclusive, setActiveEndExclusive] = useState(null);

  // Compare tool: day 1 vs day 2, independent of the period report above.
  const [date1, setDate1] = useState(null);
  const [date2, setDate2] = useState(null);
  const [day1Date, setDay1Date] = useState("");
  const [day2Date, setDay2Date] = useState("");
  const [day1Result, setDay1Result] = useState({});
  const [day2Result, setDay2Result] = useState({});
  const [day1Loaded, setDay1Loaded] = useState(false);
  const [day2Loaded, setDay2Loaded] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [comparing, setComparing] = useState(false);

  const [showCustomInput, setShowCustomInput] = useState(false);
  const [showYearInput, setShowYearInput] = useState(false);
  const [yearMenuOpen, setYearMenuOpen] = useState(false);
  const [customRangeError, setCustomRangeError] = useState("");
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [selectedEcYear, setSelectedEcYear] = useState(
    ethiopianYears[0] ? String(ethiopianYears[0].ethiopianYear) : ""
  );
  const [customerCredit, setCustomerCredit] = useState({});
  const [activeFilter, setActiveFilter] = useState("today");
  const [activeModal, setActiveModal] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [modalData, setModalData] = useState({});
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState("");
  const [exporting, setExporting] = useState("");
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [earliestLoaded, setEarliestLoaded] = useState(false);
  const [yearLoadError, setYearLoadError] = useState(false);
  const detailRequestRef = useRef(0);
  const rangeRequestRef = useRef(0);
  const compareRequestRef = useRef(0);
  const rangeAbortRef = useRef(null);
  const detailAbortRef = useRef(null);
  const compareAbortRef = useRef(null);
  const exportAbortRef = useRef(null);
  const yearAbortRef = useRef(null);
  const exportWrapRef = useRef(null);
  const exportButtonRef = useRef(null);
  const exportMenuRef = useRef(null);
  const yearFilterRef = useRef(null);
  const customFilterRef = useRef(null);

  useEffect(() => {
    return () => {
      rangeAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      compareAbortRef.current?.abort();
      exportAbortRef.current?.abort();
      yearAbortRef.current?.abort();
    };
  }, []);

  // Export menu: focus the first item on open, close on outside click or
  // Escape, and restore focus to the trigger so keyboard users are not lost.
  useEffect(() => {
    if (!showExportMenu) return undefined;

    const firstItem = exportMenuRef.current?.querySelector("button:not(:disabled)");
    firstItem?.focus();

    const handlePointer = (event) => {
      if (exportWrapRef.current?.contains(event.target)) return;
      setShowExportMenu(false);
    };
    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setShowExportMenu(false);
      exportButtonRef.current?.focus();
    };

    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("touchstart", handlePointer, { passive: true });
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("touchstart", handlePointer);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showExportMenu]);

  // Filter panels: close on outside click or Escape. Date-picker popovers for
  // the custom range render inside their filter control, so calendar clicks
  // stay inside the panel and do not dismiss it.
  useEffect(() => {
    if (!showYearInput && !showCustomInput) return undefined;

    const handlePointer = (event) => {
      const target = event.target;
      if (showYearInput && yearFilterRef.current?.contains(target)) return;
      if (showCustomInput && customFilterRef.current?.contains(target)) return;
      setShowYearInput(false);
      setShowCustomInput(false);
      setYearMenuOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setShowYearInput(false);
      setShowCustomInput(false);
      setYearMenuOpen(false);
    };

    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("touchstart", handlePointer, { passive: true });
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("touchstart", handlePointer);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showYearInput, showCustomInput]);

  const handleExportMenuKeyDown = (event) => {
    if (event.key === "Escape") {
      setShowExportMenu(false);
      exportButtonRef.current?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(
      event.currentTarget.querySelectorAll("button:not(:disabled)")
    );
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement);
    const nextIndex =
      event.key === "ArrowDown"
        ? (index + 1) % items.length
        : (index - 1 + items.length) % items.length;
    items[nextIndex]?.focus();
  };

  // Start the year list at the shop's first saved transaction. Loaded only
  // when the year picker is opened; until then (or on failure) the list falls
  // back to the current year only.
  const loadEarliestTransactionDate = async () => {
    if (earliestLoaded || yearAbortRef.current) return;
    const controller = new AbortController();
    yearAbortRef.current = controller;
    setYearLoadError(false);
    try {
      const data = await requestJson(`${API_URL}/api/reports/data-range`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (typeof data?.earliestDate === "string") {
        setEarliestTransactionDate(data.earliestDate);
      }
      setEarliestLoaded(true);
    } catch (error) {
      if (error?.aborted || controller.signal.aborted) return;
      // Keep the current-year fallback; tell the user and retry next open.
      setYearLoadError(true);
    } finally {
      if (yearAbortRef.current === controller) yearAbortRef.current = null;
    }
  };

  const toggleYearPicker = () => {
    const next = !showYearInput;
    setShowYearInput(next);
    setShowCustomInput(false);
    setYearMenuOpen(false);
    setCustomRangeError("");
    if (next) void loadEarliestTransactionDate();
  };

  // Fall back to the first option if the stored selection is out of range.
  const selectedYearValue = ethiopianYears.some(
    (year) => String(year.ethiopianYear) === String(selectedEcYear)
  )
    ? selectedEcYear
    : ethiopianYears[0]
      ? String(ethiopianYears[0].ethiopianYear)
      : "";
  const selectedYearOption = ethiopianYears.find(
    (year) => String(year.ethiopianYear) === String(selectedYearValue)
  );

  const noModelData = !modalData.rows || modalData.rows.length === 0;

  const buildRangeParams = (from, to, endExclusive) => {
    const params = new URLSearchParams();
    params.set("from", from);
    params.set("to", to);
    if (endExclusive) params.set("endExclusive", endExclusive);
    return params.toString();
  };

  const activeRangeParams = () => buildRangeParams(activeFrom, activeTo, activeEndExclusive);

  const fetchPurchaseSummary = (from, to, endExclusive = null, signal) => {
    const qs = buildRangeParams(from, to, endExclusive);
    return requestJson(`${API_URL}/api/purchase/report-summary?${qs}`, { signal });
  };

  const fetchSalesSummary = (from, to, endExclusive = null, signal) => {
    const qs = buildRangeParams(from, to, endExclusive);
    return requestJson(`${API_URL}/api/sales/report-summary?${qs}`, { signal });
  };

  const fetchCustomerCreditSummery = (signal) => {
    return requestJson(`${API_URL}/api/sale-credit/report-summary-total`, { signal });
  };

  const fetchModalDetails = (url, page = 1) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const requestId = ++detailRequestRef.current;
    setModalLoading(true);
    setModalError("");
    return requestJson(url, { signal: controller.signal })
      .then((data) => {
        if (requestId !== detailRequestRef.current || controller.signal.aborted) return;
        // Advance the page label only with the rows that actually loaded.
        setModalData(data || {});
        setPageNumber(page);
        setModalError("");
      })
      .catch((error) => {
        if (requestId !== detailRequestRef.current) return;
        if (error?.aborted || controller.signal.aborted) return;
        const message = error?.message || "Failed to load report details";
        setModalError(message);
        toast.error(message);
      })
      .finally(() => {
        if (requestId === detailRequestRef.current) {
          detailAbortRef.current = null;
          setModalLoading(false);
        }
      });
  };

  const loadCurrentRange = async (
    from = activeFrom,
    to = activeTo,
    endExclusive = activeEndExclusive,
    { reset = false } = {}
  ) => {
    rangeAbortRef.current?.abort();
    const controller = new AbortController();
    rangeAbortRef.current = controller;
    const requestId = ++rangeRequestRef.current;
    setLoading(true);
    setError("");
    // Reset only when the range changes: a plain Refresh keeps the numbers visible.
    if (reset) setLoaded(false);
    try {
      const [purchaseData, salesData, creditData] = await Promise.all([
        fetchPurchaseSummary(from, to, endExclusive, controller.signal),
        fetchSalesSummary(from, to, endExclusive, controller.signal),
        fetchCustomerCreditSummery(controller.signal),
      ]);
      // A slower earlier request must not overwrite a newer range.
      if (requestId !== rangeRequestRef.current || controller.signal.aborted) return;
      setPurchaseSummary(purchaseData || {});
      setSalesSummary(salesData || {});
      setCustomerCredit(creditData || {});
      setLoaded(true);
    } catch (error) {
      if (requestId !== rangeRequestRef.current) return;
      if (error?.aborted || controller.signal.aborted) return;
      setLoaded(false);
      setError("Could not load the report. Check the connection, then press Refresh.");
      toast.error(error?.message || "Failed to load report");
    } finally {
      if (rangeAbortRef.current === controller) {
        rangeAbortRef.current = null;
        if (requestId === rangeRequestRef.current) setLoading(false);
      }
    }
  };

  const applyPreset = (filter) => {
    const { from, to } = getReportDateRange(filter);
    setActiveFilter(filter);
    setActiveEndExclusive(null);
    setActiveFrom(from);
    setActiveTo(to);
    setShowYearInput(false);
    setShowCustomInput(false);
    setYearMenuOpen(false);
    setFromDate(null);
    setToDate(null);
    setCustomRangeError("");
    setShowExportMenu(false);
    void loadCurrentRange(from, to, null, { reset: true });
  };

  const applyEthiopianYear = (value) => {
    const selected = ethiopianYears.find(
      (year) => String(year.ethiopianYear) === String(value)
    );
    if (!selected) return;
    setSelectedEcYear(String(value));
    setActiveFilter("ethiopianYear");
    setActiveFrom(selected.startDate);
    // The backend reads the half-open range; the inclusive end is only for display.
    setActiveTo(selected.endDateInclusive);
    setActiveEndExclusive(selected.endDateExclusive);
    setShowYearInput(false);
    setShowCustomInput(false);
    setYearMenuOpen(false);
    setFromDate(null);
    setToDate(null);
    setCustomRangeError("");
    void loadCurrentRange(selected.startDate, selected.endDateInclusive, selected.endDateExclusive, {
      reset: true,
    });
  };

  const applyCustomRange = (fromIso, toIso) => {
    setActiveFilter("custom");
    setActiveFrom(fromIso);
    setActiveTo(toIso);
    setActiveEndExclusive(null);
    setShowCustomInput(false);
    setShowYearInput(false);
    setYearMenuOpen(false);
    setCustomRangeError("");
    void loadCurrentRange(fromIso, toIso, null, { reset: true });
  };

  const toggleCustomPicker = () => {
    const next = !showCustomInput;
    setShowCustomInput(next);
    setShowYearInput(false);
    setYearMenuOpen(false);
    setCustomRangeError("");
  };

  const handleCustomDateChange = (which, value) => {
    if (which === "from") setFromDate(value);
    else setToDate(value);
    setCustomRangeError("");
  };

  const applyCustomFromInputs = () => {
    const range = getAutoApplyCustomRange(fromDate, toDate);
    if (!range) {
      setCustomRangeError("Choose both dates, with From date on or before To date.");
      return;
    }
    applyCustomRange(range.from, range.to);
  };

  const fetchDaySales = async (date, day, requestId, signal) => {
    const setResult = day === 1 ? setDay1Result : setDay2Result;
    const setLoadedFlag = day === 1 ? setDay1Loaded : setDay2Loaded;
    setLoadedFlag(false);
    try {
      const data = await requestJson(
        `${API_URL}/api/sales/report-summary?${buildRangeParams(date, date)}`,
        { signal }
      );
      if (requestId !== compareRequestRef.current || signal.aborted) return;
      setResult(data || {});
      setLoadedFlag(true);
    } catch (error) {
      if (requestId !== compareRequestRef.current) return;
      if (error?.aborted || signal.aborted) return;
      toast.error(error?.message || `Failed to load day ${day} sales`);
    }
  };

  const applyCompare = () => {
    if (comparing || !date1 || !date2) return;
    const first = toIsoDate(date1);
    const second = toIsoDate(date2);
    if (!first || !second) return;
    if (first > second) {
      toast.error("Day 1 must be on or before Day 2");
      return;
    }
    compareAbortRef.current?.abort();
    const controller = new AbortController();
    compareAbortRef.current = controller;
    const requestId = ++compareRequestRef.current;
    setComparing(true);
    setDay1Date(first);
    setDay2Date(second);
    Promise.all([
      fetchDaySales(first, 1, requestId, controller.signal),
      fetchDaySales(second, 2, requestId, controller.signal),
    ]).finally(() => {
      if (compareAbortRef.current === controller) {
        compareAbortRef.current = null;
        setComparing(false);
      }
    });
  };

  const totalSale = Number(salesSummary.totalAmount || 0);
  const totalPurchase = Number(purchaseSummary.totalAmount || 0);
  const netProfit = totalSale - totalPurchase;
  const salesCount = Number(salesSummary.totalCount || 0);
  const purchaseCount = Number(purchaseSummary.totalCount || 0);
  const creditCount = Number(customerCredit.totalCount || 0);
  const rangeLabel = formatReportDateRange(activeFrom, activeTo);
  const hasResults = salesCount > 0 || purchaseCount > 0;
  const day1Value = day1Loaded ? Number(day1Result.totalAmount || 0) : null;
  const day2Value = day2Loaded ? Number(day2Result.totalAmount || 0) : null;
  const dayDelta = day1Value !== null && day2Value !== null ? day2Value - day1Value : null;

  const downloadReport = async (type) => {
    // Ref check blocks a second click in the same render tick before the
    // disabled state has a chance to apply.
    if (exporting || exportAbortRef.current) return;
    const range = activeRangeParams();
    const from = activeFrom;
    const to = activeTo;
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExporting(type);
    try {
      // The API caps pages at 500 rows, so walk every page instead of one large limit.
      const rows = await collectReportRows((page, limit) =>
        requestJson(
          `${API_URL}/api/${type === "sales" ? "sales" : "purchase"}/report-details?${range}&page=${page}&limit=${limit}`,
          { signal: controller.signal }
        )
      );
      if (controller.signal.aborted) return;
      const columns = type === "sales" ? SALES_EXPORT_COLUMNS : PURCHASE_EXPORT_COLUMNS;
      const csv = buildCsv(columns, rows);
      downloadCsvFile(`${type}-report-${from}-to-${to}.csv`, csv);
      toast.success(
        rows.length === 0
          ? "No rows to export"
          : `Exported ${rows.length} ${rows.length === 1 ? "row" : "rows"}`
      );
    } catch (error) {
      if (error?.aborted || controller.signal.aborted) return;
      toast.error(error?.message || "Failed to export report");
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
        setExporting("");
      }
    }
  };

  const openModal = (kind, url) => {
    if (!loaded || loading) return;
    setPageNumber(1);
    setModalData({});
    setModalError("");
    setActiveModal(kind);
    void fetchModalDetails(url);
  };

  const closeModal = () => {
    // Invalidate and cancel any in-flight detail request so a late response
    // can't reopen stale rows.
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    detailRequestRef.current += 1;
    setActiveModal(null);
    setPageNumber(1);
    setModalData({});
    setModalError("");
    setModalLoading(false);
  };

  const loadDetailPage = (nextPage) => {
    if (modalLoading) return;
    let url;
    if (activeModal === "sales") {
      url = `${API_URL}/api/sales/report-details?${activeRangeParams()}&page=${nextPage}&limit=5`;
    } else if (activeModal === "purchase") {
      url = `${API_URL}/api/purchase/report-details?${activeRangeParams()}&page=${nextPage}&limit=5`;
    } else {
      url = `${API_URL}/api/sale-credit/report-details?page=${nextPage}&limit=5`;
    }
    void fetchModalDetails(url, nextPage);
  };

  const { dialogRef: modalRef, overlayHandlers: modalOverlayHandlers } = useDialog(
    Boolean(activeModal),
    closeModal,
    false
  );

  const cardDetailsUrl = (kind) => {
    if (kind === "sales") {
      return `${API_URL}/api/sales/report-details?${activeRangeParams()}&page=1&limit=5`;
    }
    if (kind === "purchase") {
      return `${API_URL}/api/purchase/report-details?${activeRangeParams()}&page=1&limit=5`;
    }
    return `${API_URL}/api/sale-credit/report-details?page=1&limit=5`;
  };

  const activePresetIndex = PRESET_FILTERS.findIndex(
    (filter) => filter.key === activeFilter
  );

  return (
    <div className={report.container}>
      <header className={report.pageHeader}>
        <div>
          <h1 className={report.title}>Report</h1>
          <p className={report.subTitle} role="status">
            <span className={report.rangeLabel}>Showing</span>{" "}
            {rangeLabel || "-"}
            {loading && (
              <span className={report.loadingBadge}>
                {loaded ? "Updating." : "Loading."}
              </span>
            )}
          </p>
        </div>
        <div className={report.headerActions}>
          <button
            type="button"
            className={report.iconButton}
            onClick={() => {
              setShowExportMenu(false);
              void loadCurrentRange();
            }}
            disabled={loading}
            aria-busy={loading}
            aria-label={loading ? "Loading report" : "Refresh report"}
            title={loading ? "Loading report" : "Refresh report"}
          >
            <RefreshCw
              size={18}
              strokeWidth={1.8}
              aria-hidden="true"
              className={loading ? report.spinning : undefined}
            />
          </button>
          <div className={report.exportWrap} ref={exportWrapRef}>
            <button
              ref={exportButtonRef}
              type="button"
              className={report.primaryButton}
              onClick={() => setShowExportMenu((open) => !open)}
              disabled={!loaded || loading || Boolean(exporting)}
              aria-haspopup="menu"
              aria-expanded={showExportMenu}
            >
              {exporting ? "Exporting…" : "Export"}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
            {showExportMenu && (
              <div
                ref={exportMenuRef}
                className={report.exportMenu}
                role="menu"
                aria-label="Export report"
                onKeyDown={handleExportMenuKeyDown}
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={Boolean(exporting)}
                  onClick={() => {
                    setShowExportMenu(false);
                    void downloadReport("sales");
                  }}
                >
                  Sales — CSV
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={Boolean(exporting)}
                  onClick={() => {
                    setShowExportMenu(false);
                    void downloadReport("purchase");
                  }}
                >
                  Purchases — CSV
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className={report.filterRow} aria-label="Report period">
        <div
          className={report.pillTrack}
          role="group"
          aria-label="Preset periods"
          style={{ "--pill-index": Math.max(activePresetIndex, 0) }}
        >
          {activePresetIndex !== -1 && (
            <span className={report.pillGlide} aria-hidden="true" />
          )}
          {PRESET_FILTERS.map((filter) => {
            const isActive = activeFilter === filter.key;
            return (
              <button
                key={filter.key}
                type="button"
                onClick={() => applyPreset(filter.key)}
                className={`${report.pillButton} ${isActive ? report.pillButtonActive : ""}`}
                aria-pressed={isActive}
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        <div className={report.filterControl} ref={yearFilterRef}>
          <button
            type="button"
            onClick={toggleYearPicker}
            className={`${report.filterButton} ${
              activeFilter === "ethiopianYear" ? report.filterButtonActive : ""
            }`}
            aria-expanded={showYearInput}
            aria-pressed={activeFilter === "ethiopianYear"}
          >
            Ethiopian year
          </button>
          {showYearInput && (
            <div className={report.expandSection}>
              <div className={report.yearSelect}>
                <button
                  type="button"
                  className={report.yearSelectButton}
                  onClick={() => setYearMenuOpen((open) => !open)}
                  aria-haspopup="listbox"
                  aria-expanded={yearMenuOpen}
                  aria-label="Select Ethiopian year"
                >
                  <span className={report.yearSelectLabel}>
                    {selectedYearOption ? selectedYearOption.label : "No data yet"}
                  </span>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
                {yearMenuOpen && (
                  <div className={report.yearMenu} role="listbox" aria-label="Ethiopian years">
                    {ethiopianYears.map((year) => {
                      const value = String(year.ethiopianYear);
                      const isSelected = value === String(selectedYearValue);
                      return (
                        <button
                          key={year.ethiopianYear}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={`${report.yearOption} ${
                            isSelected ? report.yearOptionSelected : ""
                          }`}
                          onClick={() => {
                            setSelectedEcYear(value);
                            setYearMenuOpen(false);
                          }}
                        >
                          {year.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <button
                type="button"
                className={report.applyButton}
                onClick={() => applyEthiopianYear(selectedYearValue)}
                disabled={!selectedYearValue || loading}
                aria-label="Apply Ethiopian year"
              >
                Apply
              </button>
              {yearLoadError && (
                <p className={report.rangeText} role="status">
                  Could not load earlier years; showing the current year only.
                </p>
              )}
            </div>
          )}
        </div>

        <div className={report.filterControl} ref={customFilterRef}>
          <button
            type="button"
            onClick={toggleCustomPicker}
            className={`${report.filterButton} ${
              activeFilter === "custom" ? report.filterButtonActive : ""
            }`}
            aria-expanded={showCustomInput}
            aria-pressed={activeFilter === "custom"}
          >
            Custom range
          </button>
          {showCustomInput && (
            <div className={report.expandSection}>
              <DatePickerInput
                value={fromDate}
                onChange={(value) => handleCustomDateChange("from", value)}
                placeholder="From date"
                aria-label="From date"
                className={report.dateInput}
                valueFormat="DD/MM/YYYY"
                popoverProps={filterDatePopoverProps}
              />
              <DatePickerInput
                value={toDate}
                onChange={(value) => handleCustomDateChange("to", value)}
                placeholder="To date"
                aria-label="To date"
                className={report.dateInput}
                valueFormat="DD/MM/YYYY"
                popoverProps={filterDatePopoverProps}
              />
              <button
                type="button"
                className={report.applyButton}
                onClick={applyCustomFromInputs}
                disabled={loading}
                aria-label="Apply custom range"
              >
                Apply
              </button>
              {customRangeError && (
                <p id="custom-range-error" className={report.rangeText} role="alert">
                  {customRangeError}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {error && (
        <p className={report.errorBanner} role="alert">
          {error}
        </p>
      )}

      <div className={report.cardsRow} aria-busy={loading}>
        <MetricCard
          icon={ShoppingBag}
          label="Total sales"
          value={loaded ? formatMoney(totalSale) : "—"}
          meta={loaded ? formatRecordCount(salesCount) : "Not loaded"}
          onClick={() => openModal("sales", cardDetailsUrl("sales"))}
          disabled={!loaded || loading}
        />
        <MetricCard
          icon={ShoppingCart}
          label="Total purchases"
          value={loaded ? formatMoney(totalPurchase) : "—"}
          meta={loaded ? formatRecordCount(purchaseCount) : "Not loaded"}
          onClick={() => openModal("purchase", cardDetailsUrl("purchase"))}
          disabled={!loaded || loading}
        />
        <MetricCard
          icon={TrendingUp}
          label="Net profit"
          value={loaded ? formatMoney(netProfit) : "—"}
          meta="Sales − purchases"
          primary
        />
        <MetricCard
          icon={Wallet}
          label="Customer credit"
          value={loaded ? formatMoney(customerCredit.totalOwed) : "—"}
          meta={loaded ? `${creditCount} open ${creditCount === 1 ? "credit" : "credits"}` : "Not loaded"}
          onClick={() => openModal("customerCredit", cardDetailsUrl("customerCredit"))}
          disabled={!loaded || loading}
        />
      </div>

      {loaded && !loading && !hasResults && (
        <p className={report.emptyBanner}>
          No sales or purchases recorded for {rangeLabel || "this period"}.
        </p>
      )}

      {activeModal && (
        <div
          className={report.overlay}
          role="presentation"
          {...modalOverlayHandlers}
        >
          <div
            ref={modalRef}
            className={report.modal}
            role="dialog"
            aria-modal="true"
            aria-label={`${formatFilterLabel(activeFilter)} report details`}
            aria-busy={modalLoading}
          >
            <button
              type="button"
              className={report.closeButton}
              onClick={closeModal}
              aria-label="Close report details"
            >
              <FaTimes />
            </button>

            {modalError && (
              <p className={report.errorBanner} role="alert">
                {modalError}
              </p>
            )}

            {activeModal === "sales" && (
              <div>
                <div className={report.top}>
                  <h3>
                    {formatFilterLabel(activeFilter)} sales
                    {modalLoading && <span className={report.loadingBadge}>Loading…</span>}
                  </h3>
                  <div className={report.exportActions}>
                    <button
                      type="button"
                      onClick={() => void downloadReport("sales")}
                      className={report.secondaryButton}
                      disabled={noModelData || Boolean(exporting)}
                    >
                      {exporting === "sales" ? "Exporting…" : "Export CSV"}
                    </button>
                  </div>
                </div>
                <div className={report.tableWrap}>
                <table className={report.reportTable}>
                  <thead>
                    <tr>
                      <th className={report.names}>Customer name</th>
                      <th className={report.names}>Date</th>
                      <th className={report.names}>Total amount</th>
                      <th className={report.names}>Payment type</th>
                      <th className={report.names}>Status</th>
                    </tr>
                  </thead>
                  <tbody className={report.body}>
                    {modalData.rows &&
                      modalData.rows.map((item, index) => (
                        <tr key={item.saleId ?? index}>
                          <td className={report.att}>{item.customerName}</td>
                          <td className={report.att}>{formatDisplayDate(item.saleDate)}</td>
                          <td className={report.att}>{formatMoney(item.saleTotalAmount)}</td>
                          <td className={report.att}>{item.salePaymentType}</td>
                          <td className={report.att}>{getSalePaymentStatus(item)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                </div>
                {!modalLoading && !modalError && noModelData && (
                  <p className={report.emptyState}>No sales for the selected range.</p>
                )}
              </div>
            )}

            {activeModal === "purchase" && (
              <div>
                <div className={report.top}>
                  <h3>
                    {formatFilterLabel(activeFilter)} purchases
                    {modalLoading && <span className={report.loadingBadge}>Loading…</span>}
                  </h3>
                  <div className={report.exportActions}>
                    <button
                      type="button"
                      onClick={() => void downloadReport("purchase")}
                      className={report.secondaryButton}
                      disabled={noModelData || Boolean(exporting)}
                    >
                      {exporting === "purchase" ? "Exporting…" : "Export CSV"}
                    </button>
                  </div>
                </div>
                <div className={report.tableWrap}>
                <table className={report.reportTable}>
                  <thead>
                    <tr>
                      <th className={report.names}>Supplier name</th>
                      <th className={report.names}>Date</th>
                      <th className={report.names}>Total amount</th>
                      <th className={report.names}>Payment type</th>
                    </tr>
                  </thead>
                  <tbody className={report.body}>
                    {modalData.rows &&
                      modalData.rows.map((item, index) => (
                        <tr key={index}>
                          <td className={report.att}>{item.supplierName}</td>
                          <td className={report.att}>
                            {formatDisplayDate(item.purchaseDate)}
                          </td>
                          <td className={report.att}>{formatMoney(item.purchaseTotalAmount)}</td>
                          <td className={report.att}>{item.purchasePaymentType}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                </div>
                {!modalLoading && !modalError && noModelData && (
                  <p className={report.emptyState}>No purchases for the selected range.</p>
                )}
              </div>
            )}

            {activeModal === "customerCredit" && (
              <div>
                <div className={report.top}>
                  <h3>
                    Customer credit
                    {modalLoading && <span className={report.loadingBadge}>Loading…</span>}
                  </h3>
                </div>
                <div className={report.tableWrap}>
                <table className={report.reportTable}>
                  <thead>
                    <tr>
                      <th className={report.names}>Customer name</th>
                      <th className={report.names}>Credit amount</th>
                      <th className={report.names}>Sale date</th>
                      <th className={report.names}>Payment date</th>
                    </tr>
                  </thead>
                  <tbody className={report.body}>
                    {modalData.rows &&
                      modalData.rows.map((item, index) => (
                        <tr key={item.saleId ?? index}>
                          <td className={report.att}>{item.customerName}</td>
                          <td className={report.att}>{formatMoney(item.saleCreditAmount)}</td>
                          <td className={report.att}>{formatDisplayDate(item.saleDate)}</td>
                          <td className={report.att}>
                            {formatDisplayDate(item.lastPaymentDate)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                </div>
                {!modalLoading && !modalError && noModelData && (
                  <p className={report.emptyState}>No open credits.</p>
                )}
              </div>
            )}

            <div className={report.paginationRow}>
              <button
                type="button"
                className={report.secondaryButton}
                disabled={pageNumber === 1 || modalLoading}
                onClick={() => loadDetailPage(pageNumber - 1)}
              >
                Previous
              </button>
              <span className={report.pageInfo}>
                Page {pageNumber} of {modalData.totalPages || 1}
              </span>
              <button
                type="button"
                className={report.secondaryButton}
                disabled={pageNumber >= (modalData.totalPages || 1) || modalLoading}
                onClick={() => loadDetailPage(pageNumber + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      <section className={report.compareSection}>
        <button
          type="button"
          className={report.compareToggle}
          onClick={() => setShowCompare((open) => !open)}
          aria-expanded={showCompare}
          aria-controls="compare-panel"
        >
          <span className={report.compareTitle}>
            Compare two days
            <span className={report.compareHint}>
              A separate check — it does not change the period report above.
            </span>
          </span>
          <ChevronDown
            size={20}
            aria-hidden="true"
            className={showCompare ? report.chevronOpen : ""}
          />
        </button>

        {showCompare && (
          <div id="compare-panel" className={report.compareBody}>
            <div className={report.compareInputsRow}>
              <div className={report.compareInputGroup}>
                <label htmlFor="compare-day-1">Day 1</label>
                <DatePickerInput
                  id="compare-day-1"
                  value={date1}
                  onChange={setDate1}
                  placeholder="Select date"
                  valueFormat="DD/MM/YYYY"
                  popoverProps={datePopoverProps}
                />
              </div>
              <div className={report.compareInputGroup}>
                <label htmlFor="compare-day-2">Day 2</label>
                <DatePickerInput
                  id="compare-day-2"
                  value={date2}
                  onChange={setDate2}
                  placeholder="Select date"
                  valueFormat="DD/MM/YYYY"
                  popoverProps={datePopoverProps}
                />
              </div>
              <button
                type="button"
                className={report.primaryButton}
                onClick={applyCompare}
                disabled={!date1 || !date2 || comparing}
                aria-busy={comparing}
              >
                {comparing ? "Comparing…" : "Compare"}
              </button>
            </div>

            {day1Loaded || day2Loaded ? (
              <div className={report.compareResultsRow}>
                <div className={report.compareResultCard}>
                  <h4>{day1Date ? formatDisplayDate(day1Date) : "Day 1"}</h4>
                  <p className={report.compareValue}>
                    {day1Loaded ? formatMoney(day1Value) : "—"}
                  </p>
                  <p className={report.compareMeta}>Sales total</p>
                </div>
                <div className={report.compareResultCard}>
                  <h4>{day2Date ? formatDisplayDate(day2Date) : "Day 2"}</h4>
                  <p className={report.compareValue}>
                    {day2Loaded ? formatMoney(day2Value) : "—"}
                  </p>
                  <p className={report.compareMeta}>
                    {dayDelta === null
                      ? "Sales total"
                      : `${dayDelta >= 0 ? "+" : "−"}${formatMoney(Math.abs(dayDelta))} vs Day 1`}
                  </p>
                </div>
              </div>
            ) : (
              <p className={report.compareEmpty}>
                Pick two dates and press Compare to see each day's sales total.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export default Report;
