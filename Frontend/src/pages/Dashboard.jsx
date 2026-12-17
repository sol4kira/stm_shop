import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
  CalendarDays,
  ChevronRight,
  HandCoins,
  Package,
  Receipt,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  TriangleAlert,
  Truck,
  Wallet,
} from "lucide-react";
import styles from "./dashboard.module.css";
import { API_URL, apiFetch } from "../../client";
import { formatEthiopianDate } from "../utils/ethiopianYears";
import { formatMoney, formatQuantity } from "../utils/money";
import {
  formatDueDate,
  formatDueLabel,
  getDaysUntilDue,
  getDueSeverity,
  summarizeCredits,
} from "../utils/creditDeadline";

const DASHBOARD_ROW_LIMIT = 5;
const REQUEST_TIMEOUT_MS = 15000;

const SECTIONS = [
  { key: "lowStock", url: `${API_URL}/api/products/low-stock`, label: "Low stock" },
  { key: "customerCredit", url: `${API_URL}/api/sale-credit/sale-credit-deadline`, label: "Customer credits" },
  { key: "supplierCredit", url: `${API_URL}/api/purchase-credit/purchase-credit-deadline`, label: "Supplier credits" },
  { key: "totalSale", url: `${API_URL}/api/sales/todays-sales-total`, label: "Today's sales" },
  { key: "totalPurchase", url: `${API_URL}/api/purchase/todays-purchase-total`, label: "Today's purchases" },
];

// Summary endpoints wrap the number in a differently named field.
const SUMMARY_FIELDS = {
  totalSale: "todaysSalesTotal",
  totalPurchase: "todaysPurchaseTotal",
};

async function fetchJson(url, parentSignal) {
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);
  const forwardAbort = () => timeoutController.abort();
  parentSignal?.addEventListener("abort", forwardAbort, { once: true });

  try {
    const response = await apiFetch(url, { signal: timeoutController.signal });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.message || `Request failed (${response.status})`);
    }
    return response.json();
  } finally {
    clearTimeout(timeoutId);
    parentSignal?.removeEventListener("abort", forwardAbort);
  }
}

function formatClockTime(date) {
  if (!date) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatGregorianToday(date) {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function sortByQuantity(list) {
  return [...list].sort((left, right) => Number(left.productQuantity) - Number(right.productQuantity));
}

function sortByDueDate(list, field) {
  return [...list].sort((left, right) => {
    const leftTime = new Date(left[field]).getTime();
    const rightTime = new Date(right[field]).getTime();
    if (Number.isNaN(leftTime)) return 1;
    if (Number.isNaN(rightTime)) return -1;
    return leftTime - rightTime;
  });
}

function formatCount(total, singular) {
  if (total > DASHBOARD_ROW_LIMIT) return `Showing ${DASHBOARD_ROW_LIMIT} of ${total}`;
  return `${total} ${total === 1 ? singular : `${singular}s`}`;
}

function formatCreditCardMeta(summary, emptyText) {
  if (!summary) return emptyText;
  if (summary.count === 0) return "No open credits";
  const openLabel = `${summary.count} open`;
  if (summary.overdueCount > 0) return `${summary.overdueCount} overdue • ${openLabel}`;
  if (summary.dueSoonCount > 0) return `${summary.dueSoonCount} due soon • ${openLabel}`;
  return openLabel;
}

// One panel shell so all three tables share the same header, 5-row cap,
// empty state, error state and navigation affordance.
function Panel({
  icon: Icon,
  title,
  total,
  metaPrefix,
  loaded,
  loading,
  error,
  emptyMessage,
  unit,
  viewAllTo,
  children,
}) {
  const hasRows = loaded && total > 0;
  const countText = !loaded
    ? loading
      ? "Loading…"
      : "Not loaded"
    : hasRows
      ? formatCount(total, unit)
      : "None";
  const metaText = hasRows && metaPrefix ? `${metaPrefix} • ${countText}` : countText;

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div className={styles.panelTitleWrap}>
          <Icon size={18} strokeWidth={1.8} aria-hidden="true" className={styles.panelIcon} />
          <h2 className={styles.subTitle}>{title}</h2>
        </div>
        <div className={styles.panelMetaWrap}>
          <span className={styles.panelMeta}>{metaText}</span>
          {viewAllTo && (
            <Link className={styles.viewAll} to={viewAllTo}>
              {hasRows && total > DASHBOARD_ROW_LIMIT ? "View all" : "Open"}
              <ChevronRight size={14} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      {error && (
        <p className={styles.panelState}>
          Could not load {title.toLowerCase()}. Try again.
        </p>
      )}
      {!error && !loaded && (
        <p className={styles.panelState}>
          {loading ? `Loading ${title.toLowerCase()}…` : "This list appears after you load the dashboard."}
        </p>
      )}
      {!error && loaded && !hasRows && <p className={styles.panelState}>{emptyMessage}</p>}
      {!error && hasRows && children}
    </section>
  );
}

function Dashboard() {
  const [data, setData] = useState({
    lowStock: null,
    customerCredit: null,
    supplierCredit: null,
    totalSale: null,
    totalPurchase: null,
  });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [today, setToday] = useState(() => new Date());
  const inFlightRef = useRef(false);
  const abortRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const loadDashboard = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      // allSettled: one broken endpoint must not black out the other four.
      const results = await Promise.allSettled(
        SECTIONS.map((section) => fetchJson(section.url, controller.signal))
      );
      if (controller.signal.aborted) return;

      const nextData = {};
      const nextErrors = {};

      results.forEach((result, index) => {
        const { key } = SECTIONS[index];
        if (result.status === "rejected") {
          nextErrors[key] = result.reason?.message || "Request failed";
          return;
        }

        const value = result.value;
        if (key === "lowStock" || key === "customerCredit" || key === "supplierCredit") {
          nextData[key] = Array.isArray(value) ? value : [];
          return;
        }
        nextData[key] = Number(value?.[SUMMARY_FIELDS[key]]) || 0;
      });

      setData((previous) => ({ ...previous, ...nextData }));
      setErrors(nextErrors);

      const loadedCount = Object.keys(nextData).length;
      if (loadedCount > 0) {
        const now = new Date();
        setLastUpdated(now);
        setToday(now);
      } else {
        toast.error("Could not reach the server");
      }
    } catch {
      if (!controller.signal.aborted) {
        toast.error("Failed to load dashboard");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
      inFlightRef.current = false;
    }
  }, []);

  const hasLoaded = Object.values(data).some((value) => value !== null);
  const failedSections = SECTIONS.filter((section) => errors[section.key]).map((section) => section.label);
  const ethiopianDate = formatEthiopianDate(today);
  const gregorianDate = formatGregorianToday(today);

  const lowStock = useMemo(() => sortByQuantity(data.lowStock || []), [data.lowStock]);
  const outOfStockCount = useMemo(
    () => lowStock.filter((item) => Number(item.productQuantity) <= 0).length,
    [lowStock]
  );
  const customerCredit = useMemo(
    () => sortByDueDate(data.customerCredit || [], "saleCreditDueDate"),
    [data.customerCredit]
  );
  const supplierCredit = useMemo(
    () => sortByDueDate(data.supplierCredit || [], "purchaseCreditDueDate"),
    [data.supplierCredit]
  );
  const customerSummary = useMemo(
    () => summarizeCredits(data.customerCredit, "saleCreditDueDate", "saleCreditAmount"),
    [data.customerCredit]
  );
  const supplierSummary = useMemo(
    () => summarizeCredits(data.supplierCredit, "purchaseCreditDueDate", "purchaseCreditAmount"),
    [data.supplierCredit]
  );

  const actionLabel = loading
    ? hasLoaded
      ? "Refreshing…"
      : "Loading…"
    : hasLoaded
      ? "Refresh"
      : "Load dashboard";

  const summaryMeta = (key, label) => {
    if (loading && data[key] === null) return "Loading…";
    if (errors[key]) return data[key] === null ? "Could not load" : "Stale — refresh failed";
    return data[key] === null ? "Not loaded" : label;
  };

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div className={styles.headerMeta}>
          <h1 className={styles.title}>Dashboard</h1>
          <p className={styles.metaRow}>
            <CalendarDays size={14} strokeWidth={1.8} aria-hidden="true" className={styles.metaIcon} />
            <span className={styles.ethiopianDate}>Ethiopian date: {ethiopianDate}</span>
            <span className={styles.metaDot} aria-hidden="true">•</span>
            <span className={styles.updatedAt}>{gregorianDate}</span>
            <span className={styles.metaDot} aria-hidden="true">•</span>
            <span className={styles.updatedAt} aria-live="polite">
              {loading
                ? "Fetching latest data…"
                : lastUpdated
                  ? `Updated ${formatClockTime(lastUpdated)}`
                  : "Not loaded yet"}
            </span>
          </p>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={`${styles.refreshBtn} ${hasLoaded ? "" : styles.refreshPrimary}`}
            onClick={() => void loadDashboard()}
            disabled={loading}
          >
            <RefreshCw
              size={16}
              strokeWidth={1.8}
              aria-hidden="true"
              className={loading ? styles.spinning : undefined}
            />
            <span>{actionLabel}</span>
          </button>
        </div>
      </header>

      {failedSections.length > 0 && !loading && (
        <p className={styles.errorBanner} role="alert">
          {lastUpdated
            ? `Could not refresh ${failedSections.join(", ")}. Showing data from ${formatClockTime(lastUpdated)}.`
            : `Could not load ${failedSections.join(", ")}. Check that the server is running and try again.`}
        </p>
      )}

      <div className={styles.content} aria-busy={loading}>
        <div className={styles.summaryRow}>
          <button
            type="button"
            className={styles.totalCard}
            onClick={() => navigate("/Sales")}
            aria-label="Open the Sales page"
          >
            <span className={styles.cardLabel}>
              <ShoppingBag size={16} strokeWidth={1.8} aria-hidden="true" />
              Today's sales
            </span>
            <span className={styles.cardValue}>
              {data.totalSale === null ? "—" : formatMoney(data.totalSale)}
            </span>
            <span className={styles.cardFoot}>
              <span className={styles.cardMeta}>{summaryMeta("totalSale", "Sales recorded today")}</span>
              <span className={styles.cardLink}>
                Open sales
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            </span>
          </button>

          <button
            type="button"
            className={styles.totalCard}
            onClick={() => navigate("/Purchases")}
            aria-label="Open the Purchases page"
          >
            <span className={styles.cardLabel}>
              <ShoppingCart size={16} strokeWidth={1.8} aria-hidden="true" />
              Today's purchases
            </span>
            <span className={styles.cardValue}>
              {data.totalPurchase === null ? "—" : formatMoney(data.totalPurchase)}
            </span>
            <span className={styles.cardFoot}>
              <span className={styles.cardMeta}>{summaryMeta("totalPurchase", "Purchases recorded today")}</span>
              <span className={styles.cardLink}>
                Open purchases
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            </span>
          </button>

          <button
            type="button"
            className={styles.totalCard}
            onClick={() => navigate("/credits/customer")}
            aria-label="Open the Customer Credits page"
          >
            <span className={styles.cardLabel}>
              <HandCoins size={16} strokeWidth={1.8} aria-hidden="true" />
              Customer credits
            </span>
            <span className={styles.cardValue}>
              {customerSummary === null ? "—" : formatMoney(customerSummary.totalAmount)}
            </span>
            <span className={styles.cardFoot}>
              <span
                className={`${styles.cardMeta} ${
                  customerSummary?.overdueCount > 0 ? styles.cardMetaOverdue : ""
                }`}
              >
                {summaryMeta(
                  "customerCredit",
                  formatCreditCardMeta(customerSummary, "Not loaded")
                )}
              </span>
              <span className={styles.cardLink}>
                Open credits
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            </span>
          </button>

          <button
            type="button"
            className={styles.totalCard}
            onClick={() => navigate("/credits/supplier")}
            aria-label="Open the Supplier Credits page"
          >
            <span className={styles.cardLabel}>
              <Receipt size={16} strokeWidth={1.8} aria-hidden="true" />
              Supplier credits
            </span>
            <span className={styles.cardValue}>
              {supplierSummary === null ? "—" : formatMoney(supplierSummary.totalAmount)}
            </span>
            <span className={styles.cardFoot}>
              <span
                className={`${styles.cardMeta} ${
                  supplierSummary?.overdueCount > 0 ? styles.cardMetaOverdue : ""
                }`}
              >
                {summaryMeta(
                  "supplierCredit",
                  formatCreditCardMeta(supplierSummary, "Not loaded")
                )}
              </span>
              <span className={styles.cardLink}>
                Open credits
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            </span>
          </button>
        </div>

        <Panel
          icon={lowStock.length > 0 ? TriangleAlert : Package}
          title="Low stock"
          total={lowStock.length}
          metaPrefix={outOfStockCount > 0 ? `${outOfStockCount} out of stock` : ""}
          loaded={data.lowStock !== null}
          loading={loading}
          error={Boolean(errors.lowStock)}
          emptyMessage="No low-stock products."
          unit="product"
          viewAllTo="/Products"
        >
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Type</th>
                  <th scope="col" className={styles.num}>Qty</th>
                  <th scope="col" className={styles.num}>Buying</th>
                  <th scope="col" className={styles.num}>Selling</th>
                </tr>
              </thead>
              <tbody>
                {lowStock.slice(0, DASHBOARD_ROW_LIMIT).map((item) => {
                  const qty = Number(item.productQuantity);
                  const isOut = Number.isFinite(qty) && qty <= 0;
                  return (
                    <tr key={item.productId}>
                      <td>{item.productName}</td>
                      <td className={styles.mutedCell}>{item.productType}</td>
                      <td className={`${styles.num} ${styles.qtyCell}`}>
                        {isOut ? (
                          <span className={styles.stockOutBadge}>Out (0)</span>
                        ) : (
                          formatQuantity(item.productQuantity)
                        )}
                      </td>
                      <td className={styles.num}>{formatMoney(item.productPurchasingPrice)}</td>
                      <td className={styles.num}>{formatMoney(item.productSellingPrice)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className={styles.deadlineGrid}>
          <Panel
            icon={Wallet}
            title="Customer credit deadlines"
            total={customerCredit.length}
            loaded={data.customerCredit !== null}
            loading={loading}
            error={Boolean(errors.customerCredit)}
            emptyMessage="No outstanding customer credits."
            unit="credit"
            viewAllTo="/credits/customer"
          >
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Customer</th>
                    <th scope="col" className={styles.num}>Amount</th>
                    <th scope="col">Due</th>
                  </tr>
                </thead>
                <tbody>
                  {customerCredit.slice(0, DASHBOARD_ROW_LIMIT).map((item) => {
                    const days = getDaysUntilDue(item.saleCreditDueDate);
                    return (
                      <tr key={item.saleCreditId ?? item.saleId}>
                        <td>
                          <span className={styles.partyName}>{item.customerName}</span>
                          {item.saleId != null && (
                            <span className={styles.rowId}>Sale #{item.saleId}</span>
                          )}
                        </td>
                        <td className={styles.num}>{formatMoney(item.saleCreditAmount)}</td>
                        <td>
                          <span className={styles.dueDate}>{formatDueDate(item.saleCreditDueDate)}</span>
                          <span className={`${styles.dueRelative} ${styles[getDueSeverity(days)]}`}>
                            {formatDueLabel(days)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel
            icon={Truck}
            title="Supplier credit deadlines"
            total={supplierCredit.length}
            loaded={data.supplierCredit !== null}
            loading={loading}
            error={Boolean(errors.supplierCredit)}
            emptyMessage="No outstanding supplier credits."
            unit="credit"
            viewAllTo="/credits/supplier"
          >
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Supplier</th>
                    <th scope="col" className={styles.num}>Amount</th>
                    <th scope="col">Due</th>
                  </tr>
                </thead>
                <tbody>
                  {supplierCredit.slice(0, DASHBOARD_ROW_LIMIT).map((item) => {
                    const days = getDaysUntilDue(item.purchaseCreditDueDate);
                    return (
                      <tr key={item.purchaseCreditId ?? item.purchaseId}>
                        <td>
                          <span className={styles.partyName}>{item.supplierName}</span>
                          {item.purchaseId != null && (
                            <span className={styles.rowId}>Purchase #{item.purchaseId}</span>
                          )}
                        </td>
                        <td className={styles.num}>{formatMoney(item.purchaseCreditAmount)}</td>
                        <td>
                          <span className={styles.dueDate}>{formatDueDate(item.purchaseCreditDueDate)}</span>
                          <span className={`${styles.dueRelative} ${styles[getDueSeverity(days)]}`}>
                            {formatDueLabel(days)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

export default Dashboard;
