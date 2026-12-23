import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import styles from "../pages/product.module.css";
import saleStyle from "../pages/sales.module.css";
import { FaTimes } from "react-icons/fa";
import { RefreshCw } from "lucide-react";
import { API_URL } from "../../client";
import { useAuth } from "../context/AuthContext";
import { requestJson } from "../api/request";
import { useMutation } from "../hooks/useMutation";
import { useDialog } from "../hooks/useDialog";
import { canRecordCreditPayments } from "../utils/navigation";
import { centsToNumber, formatMoney, toCents } from "../utils/money";
import { matchesSearch } from "../utils/search";
import { formatDisplayDate } from "../utils/dates";
import {
  formatLineSubtotal,
  formatQuantitiesByUnit,
  formatQuantityWithUnit,
} from "../utils/units";
import {
  buildOutstandingByParty,
  collectPaymentDates,
  filterCreditsByParty,
  formatPaymentDates,
  readCreditAmounts,
  sortCreditRows,
} from "../utils/creditLedger";
import toast from "react-hot-toast";

const SEARCH_FIELDS = [
  "partyName",
  "partyTin",
  "partyCompany",
  "initialAmount",
  "paid",
  "remaining",
  "outstandingDebt",
  "paymentDate",
  "paymentDateLabel",
  "recordId",
];

function CreditLedger({ config }) {
  const { role } = useAuth();
  const canRecordPayment = canRecordCreditPayments(role);
  const [searchParams, setSearchParams] = useSearchParams();
  const partyFilterId = searchParams.get("partyId") || "";
  const [credit, setCredit] = useState([]);
  const [parties, setParties] = useState([]);
  const [products, setProducts] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [filteredBy, setFilteredBy] = useState("date");
  const [payment, setPayment] = useState({ amount: "" });
  const [selectedCredit, setSelectedCredit] = useState(null);
  const [creditHistory, setCreditHistory] = useState(null);
  const [creditPayments, setCreditPayments] = useState([]);
  const [creditDetail, setCreditDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [readError, setReadError] = useState("");
  const [historyLoadingId, setHistoryLoadingId] = useState(null);
  const [detailsLoadingId, setDetailsLoadingId] = useState(null);
  const readAbortRef = useRef(null);
  const historyAbortRef = useRef(null);
  const detailAbortRef = useRef(null);
  const mutation = useMutation();
  const {
    pending: isPaying,
    error: paymentServerError,
    run,
    reset,
    cancel,
  } = mutation;

  useEffect(() => {
    return () => {
      readAbortRef.current?.abort();
      historyAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);

  const partyNameFor = useCallback(
    (item) => {
      const party = parties.find(
        (candidate) =>
          String(candidate[config.partyIdKey]) === String(item?.[config.partyIdKey])
      );
      return party?.[config.partyNameKey] || "";
    },
    [parties, config.partyIdKey, config.partyNameKey]
  );

  const refreshAll = async () => {
    if (loading) return;
    readAbortRef.current?.abort();
    const controller = new AbortController();
    readAbortRef.current = controller;
    setLoading(true);
    setReadError("");
    try {
      const [creditData, partyData] = await Promise.all([
        requestJson(`${API_URL}${config.creditEndpoint}`, {
          signal: controller.signal,
        }),
        requestJson(`${API_URL}${config.partyEndpoint}`, {
          signal: controller.signal,
        }),
      ]);
      if (controller.signal.aborted) return;
      setCredit(Array.isArray(creditData) ? creditData : []);
      setParties(Array.isArray(partyData) ? partyData : []);
      setLoaded(true);
    } catch (error) {
      if (error?.aborted || controller.signal.aborted) return;
      setReadError(
        "Could not load credits. Check the connection, then press Refresh."
      );
      toast.error(config.loadErrorMessage);
    } finally {
      if (readAbortRef.current === controller) {
        readAbortRef.current = null;
        setLoading(false);
      }
    }
  };

  const refreshCreditList = async () => {
    readAbortRef.current?.abort();
    const controller = new AbortController();
    readAbortRef.current = controller;
    try {
      const data = await requestJson(`${API_URL}${config.creditEndpoint}`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return null;
      setCredit(Array.isArray(data) ? data : []);
      setLoaded(true);
      return data;
    } finally {
      if (readAbortRef.current === controller) {
        readAbortRef.current = null;
      }
    }
  };

  const loadPayments = async (creditId) => {
    historyAbortRef.current?.abort();
    const controller = new AbortController();
    historyAbortRef.current = controller;
    setHistoryLoadingId(creditId);
    try {
      const data = await requestJson(`${API_URL}${config.paymentsUrl(creditId)}`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return [];
      const rows = Array.isArray(data) ? data : [];
      setCreditPayments(rows);
      return rows;
    } catch (error) {
      if (error?.aborted || controller.signal.aborted) return [];
      setCreditPayments([]);
      toast.error("Failed to load payment history");
      return [];
    } finally {
      if (historyAbortRef.current === controller) {
        historyAbortRef.current = null;
        setHistoryLoadingId(null);
      }
    }
  };

  const openPayment = (item) => {
    if (!canRecordPayment) return;
    reset();
    setPayment({ amount: "" });
    setSelectedCredit(item);
    setCreditPayments([]);
    void loadPayments(item[config.creditIdKey]);
  };

  const openHistory = (item) => {
    setCreditHistory(item);
    setCreditPayments([]);
    void loadPayments(item[config.creditIdKey]);
  };

  const closePaymentModal = () => {
    if (isPaying) return;
    cancel();
    reset();
    setSelectedCredit(null);
    setPayment({ amount: "" });
  };

  const closeHistoryModal = () => {
    historyAbortRef.current?.abort();
    setCreditHistory(null);
    setCreditPayments([]);
  };

  const closeDetails = () => {
    detailAbortRef.current?.abort();
    setCreditDetail(null);
  };

  const openDetails = async (recordId) => {
    if (recordId === null || recordId === undefined) return;
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    setDetailsLoadingId(recordId);
    try {
      const [detailData, productData] = await Promise.all([
        requestJson(`${API_URL}${config.detail.url(recordId)}`, {
          signal: controller.signal,
        }),
        products.length > 0
          ? Promise.resolve(products)
          : requestJson(`${API_URL}/api/products`, {
              signal: controller.signal,
            }).catch((error) => {
              if (error?.aborted) throw error;
              return [];
            }),
      ]);
      if (controller.signal.aborted) return;
      setCreditDetail(detailData);
      if (Array.isArray(productData) && productData.length > 0) {
        setProducts(productData);
      }
    } catch (error) {
      if (error?.aborted || controller.signal.aborted) return;
      toast.error(error?.message || "Failed to load details");
    } finally {
      if (detailAbortRef.current === controller) {
        detailAbortRef.current = null;
        setDetailsLoadingId(null);
      }
    }
  };

  const { dialogRef: paymentDialogRef, overlayHandlers: paymentOverlayHandlers } =
    useDialog(canRecordPayment && Boolean(selectedCredit), closePaymentModal, isPaying);
  const { dialogRef: historyDialogRef, overlayHandlers: historyOverlayHandlers } =
    useDialog(Boolean(creditHistory), closeHistoryModal, false);
  const { dialogRef: detailDialogRef, overlayHandlers: detailOverlayHandlers } =
    useDialog(Boolean(creditDetail), closeDetails, false);

  const remainingCents = selectedCredit
    ? toCents(selectedCredit[config.creditAmountKey] ?? 0) ?? 0
    : 0;
  const paymentCents = toCents(payment.amount);
  const overpayment =
    !!selectedCredit &&
    paymentCents !== null &&
    paymentCents > remainingCents;
  const paymentInvalid =
    !selectedCredit ||
    paymentCents === null ||
    paymentCents <= 0 ||
    overpayment ||
    remainingCents <= 0;

  const submitPayment = async () => {
    if (!canRecordPayment || paymentInvalid || isPaying) return;
    const result = await run(
      `${API_URL}${config.paymentUrl(selectedCredit[config.creditIdKey])}`,
      {
        method: "POST",
        body: { [config.paymentField]: centsToNumber(paymentCents) },
        requestPrefix: config.requestPrefix,
      }
    );
    if (!result?.ok) return;

    setSelectedCredit(null);
    setPayment({ amount: "" });
    try {
      await refreshCreditList();
    } catch (error) {
      if (error?.aborted) return;
      toast.error("Payment saved, but the credit list could not be refreshed.");
      return;
    }
    toast.success(
      result.data?.idempotent
        ? "Payment already recorded"
        : "Payment added successfully"
    );
  };

  const outstandingByParty = useMemo(
    () =>
      buildOutstandingByParty(credit, config.partyIdKey, config.creditAmountKey),
    [credit, config.partyIdKey, config.creditAmountKey]
  );

  const sortedCredit = useMemo(() => {
    const entries = credit.map((item) => {
      const amounts = readCreditAmounts(config, item);
      const partyName = partyNameFor(item);
      const party = parties.find(
        (candidate) =>
          String(candidate[config.partyIdKey]) === String(item?.[config.partyIdKey])
      );
      const partyId = item[config.partyIdKey];
      const partyTin = party?.[config.partyTinKey] || "";
      const partyCompany = party?.[config.partyCompanyKey] || "";
      const outstandingDebt = outstandingByParty.get(String(partyId)) || 0;
      const paymentDate = item.lastPaymentDate || "";
      const recordId = item[config.recordIdKey];
      return {
        item,
        partyId,
        partyName,
        partyTin,
        partyCompany,
        ...amounts,
        outstandingDebt,
        paymentDate,
        recordId,
        searchFields: {
          partyName,
          partyTin,
          partyCompany,
          initialAmount: amounts.initialAmount,
          paid: amounts.paid,
          remaining: amounts.remaining,
          outstandingDebt,
          paymentDate,
          paymentDateLabel: paymentDate ? formatDisplayDate(paymentDate) : "",
          recordId,
        },
      };
    });
    const rows = filterCreditsByParty(entries, "partyId", partyFilterId).filter(
      (entry) =>
        matchesSearch(
          searchTerm,
          SEARCH_FIELDS.map((key) => entry.searchFields[key])
        )
    );
    return sortCreditRows(rows, filteredBy);
  }, [
    credit,
    config,
    filteredBy,
    outstandingByParty,
    parties,
    partyFilterId,
    partyNameFor,
    searchTerm,
  ]);

  const filterParty = partyFilterId
    ? parties.find(
        (candidate) => String(candidate[config.partyIdKey]) === String(partyFilterId)
      )
    : null;
  const filterPartyName = filterParty?.[config.partyNameKey] || "";
  const clearPartyFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("partyId");
    setSearchParams(next, { replace: true });
  };

  const selectedAmounts = selectedCredit
    ? readCreditAmounts(config, selectedCredit)
    : null;
  const lastPayment =
    creditPayments.length > 0
      ? creditPayments[creditPayments.length - 1]
      : null;

  const detailRecord = creditDetail?.[config.detail.rootKey]?.[0] || null;
  const detailItems = creditDetail?.items || [];
  const detailPaymentDates = creditDetail
    ? collectPaymentDates(creditDetail, config.detail.paymentDateKey)
    : [];
  const detailPartyName = detailRecord
    ? partyNameFor(detailRecord) || config.unknownPartyLabel
    : "";
  const detailProductFor = (productId) =>
    products.find((product) => String(product.productId) === String(productId));
  const detailQuantitySummary = formatQuantitiesByUnit(
    detailItems.map((item) => {
      const productId = item.ProductId ?? item.productId;
      return {
        quantity: item.quantity,
        unit: item.productUnit || detailProductFor(productId)?.productUnit,
      };
    })
  );

  return (
    <div>
      <div className={styles.top}>
        <div>
          <h1 className={styles.title}>{config.title}</h1>
        </div>
        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => void refreshAll()}
            disabled={loading}
            aria-busy={loading}
            aria-label={`Refresh ${config.title.toLowerCase()}`}
            title={`Refresh ${config.title.toLowerCase()}`}
          >
            <RefreshCw
              size={18}
              strokeWidth={1.8}
              aria-hidden="true"
              className={loading ? styles.spinning : undefined}
            />
          </button>
        </div>
      </div>

      <div className={styles.adjust}>
        <div className={styles.searchField}>
          <input
            type="text"
            placeholder="Search name, amount, date..."
            className={styles.search}
            value={searchTerm}
            aria-label={config.searchLabel}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
          <span className={styles.searchLabel} aria-hidden="true">
            {config.searchLabel}
          </span>
        </div>
        <select
          className={styles.filter}
          value={filteredBy}
          aria-label={config.sortLabel}
          onChange={(event) => setFilteredBy(event.target.value)}
        >
          <option value="date">Sort by payment date</option>
          <option value="name">Name</option>
        </select>
      </div>

      {readError && (
        <p className={styles.errorBanner} role="alert">
          {readError}
        </p>
      )}

      {partyFilterId && (
        <div className={styles.filterBanner}>
          <span>
            Showing open credits for{" "}
            <strong>{filterPartyName || "Unknown"}</strong>
          </span>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={clearPartyFilter}
          >
            Clear filter
          </button>
        </div>
      )}

      <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead className={styles.header}>
          <tr>
            <th className={styles.names}>{config.partyColumnLabel}</th>
            <th className={styles.names}>TIN</th>
            <th className={styles.names}>Company represented</th>
            <th className={styles.names}>Initial Amount</th>
            <th className={styles.names}>Paid</th>
            <th className={styles.names}>Remaining</th>
            <th className={styles.names}>Outstanding debt</th>
            <th className={styles.names}>Payment date</th>
            <th className={styles.names}>{config.recordColumnLabel}</th>
            {canRecordPayment && <th className={styles.names}>Action</th>}
          </tr>
        </thead>
        <tbody className={styles.body}>
          {sortedCredit.map(
            ({
              item,
              partyName,
              partyTin,
              partyCompany,
              initialAmount,
              paid,
              remaining,
              outstandingDebt,
              paymentDate,
              recordId,
            }) => {
              const creditId = item[config.creditIdKey];
              const isLoadingHistory = historyLoadingId === creditId;
              return (
                <tr key={creditId} className={styles.row}>
                  <td className={styles.att}>
                    <button
                      type="button"
                      className={styles.rowButton}
                      onClick={() => openHistory(item)}
                    >
                      {partyName || config.unknownPartyLabel}
                    </button>
                  </td>
                  <td className={styles.att}>{partyTin || "—"}</td>
                  <td className={styles.att}>{partyCompany || "—"}</td>
                  <td className={styles.att}>{formatMoney(initialAmount)}</td>
                  <td className={styles.att}>{formatMoney(paid)}</td>
                  <td className={styles.att}>{formatMoney(remaining)}</td>
                  <td className={styles.att}>{formatMoney(outstandingDebt)}</td>
                  <td className={styles.att}>
                    {formatDisplayDate(paymentDate)}
                    {isLoadingHistory ? " (loading...)" : ""}
                  </td>
                  <td className={styles.att}>
                    <button
                      type="button"
                      className={styles.rowButton}
                      onClick={() => void openDetails(recordId)}
                    >
                      {recordId}
                    </button>
                    {detailsLoadingId === recordId ? " (loading...)" : ""}
                  </td>
                  {canRecordPayment && (
                    <td className={styles.att}>
                      <button
                        type="button"
                        onClick={() => openPayment(item)}
                        className={styles.submit}
                        disabled={isPaying || remaining <= 0}
                      >
                        Pay
                      </button>
                    </td>
                  )}
                </tr>
              );
            }
          )}
        </tbody>
      </table>
      </div>

      {!loading && loaded && credit.length === 0 && (
        <p className={styles.emptyState}>{config.emptyMessage}</p>
      )}
      {!loading && loaded && credit.length > 0 && sortedCredit.length === 0 && (
        <p className={styles.emptyState}>No credits match your filters.</p>
      )}
      {!loaded && !loading && (
        <p className={styles.emptyState}>{config.initialMessage}</p>
      )}

      {canRecordPayment && selectedCredit && selectedAmounts && (
        <div className={styles.overlay} {...paymentOverlayHandlers}>
          <div
            ref={paymentDialogRef}
            className={styles.model}
            role="dialog"
            aria-modal="true"
            aria-label="Record payment"
            aria-busy={isPaying}
          >
            <button
              type="button"
              onClick={closePaymentModal}
              className={styles.closeBtn}
              disabled={isPaying}
              aria-label="Close"
            >
              <FaTimes />
            </button>
            <h3>Record payment</h3>
            <p>Initial amount: {formatMoney(selectedAmounts.initialAmount)}</p>
            <p>Already paid: {formatMoney(selectedAmounts.paid)}</p>
            <p>Remaining amount: {formatMoney(selectedAmounts.remaining)}</p>
            <p>
              Last payment:{" "}
              {historyLoadingId === selectedCredit[config.creditIdKey]
                ? "Loading..."
                : lastPayment
                  ? formatMoney(lastPayment[config.paymentAmountKey])
                  : "No payments yet"}
            </p>
            <label htmlFor="credit-payment-amount">Amount to pay</label>
            <input
              id="credit-payment-amount"
              type="number"
              min="0"
              step="0.01"
              value={payment.amount}
              disabled={isPaying}
              onChange={(event) => setPayment({ amount: event.target.value })}
            />
            <button
              disabled={paymentInvalid || isPaying}
              type="button"
              className={styles.submit}
              onClick={() => void submitPayment()}
            >
              {isPaying ? "Saving..." : "Save payment"}
            </button>
            {overpayment && (
              <p className={styles.errorText}>
                Amount cannot be greater than remaining credit.
              </p>
            )}
            {paymentServerError && (
              <p className={styles.errorBanner} role="alert">
                {paymentServerError}
              </p>
            )}
          </div>
        </div>
      )}

      {creditHistory && (
        <div className={styles.overlay} {...historyOverlayHandlers}>
          <div
            ref={historyDialogRef}
            className={styles.model}
            role="dialog"
            aria-modal="true"
            aria-label="Payment history"
          >
            <button
              type="button"
              onClick={closeHistoryModal}
              className={styles.closeBtn}
              aria-label="Close"
            >
              <FaTimes />
            </button>
            <h3>Payment history</h3>
            {historyLoadingId === creditHistory[config.creditIdKey] ? (
              <p>Loading...</p>
            ) : creditPayments.length > 0 ? (
              <div className={styles.historyList}>
                {creditPayments.map((row, index) => (
                  <div
                    key={row[config.paymentIdKey] || index}
                    className={styles.historyRow}
                  >
                    <span>{formatDisplayDate(row.paymentDate)}</span>
                    <span>{formatMoney(row[config.paymentAmountKey])}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p>No payments made yet.</p>
            )}
          </div>
        </div>
      )}

      {creditDetail && (
        <div className={styles.overlay} {...detailOverlayHandlers}>
          <div
            ref={detailDialogRef}
            className={styles.model}
            role="dialog"
            aria-modal="true"
            aria-label={`${config.detail.recordLabel} details`}
          >
            <button
              type="button"
              onClick={closeDetails}
              className={styles.closeBtn}
              aria-label="Close"
            >
              <FaTimes />
            </button>
            <h3>{config.detail.recordLabel} details</h3>
            <div className={styles.modelForm}>
              <label>{config.detail.dateLabel}</label>
              <input
                value={formatDisplayDate(detailRecord?.[config.detail.dateKey])}
                disabled
              />
              <label>Payment method</label>
              <input
                value={
                  creditDetail.payment?.[0]?.[config.detail.paymentTypeKey] || ""
                }
                disabled
              />
              <label>{config.detail.totalLabel}</label>
              <input
                value={formatMoney(detailRecord?.[config.detail.totalKey])}
                disabled
              />
              <label>Payment date(s)</label>
              <input value={formatPaymentDates(detailPaymentDates)} disabled />
              <label>Quantity</label>
              <input value={detailQuantitySummary} disabled />
              <label>{config.detail.partyLabel}</label>
              <input value={detailPartyName} disabled />
              <label>{config.detail.timeLabel}</label>
              <input value={detailRecord?.[config.detail.timeKey] || ""} disabled />
              <h4 className={saleStyle.sectionTitle}>Products</h4>
              <div className={saleStyle.productList}>
                {detailItems.map((item, index) => {
                  const productId = item.ProductId ?? item.productId;
                  const product = detailProductFor(productId);
                  const unit = item.productUnit || product?.productUnit;
                  const price = item[config.detail.itemPriceKey];
                  return (
                    <div
                      key={`${productId}-${index}`}
                      className={saleStyle.productCard}
                    >
                      <p className={saleStyle.productName}>
                        {product?.productName || `Product #${productId}`}
                      </p>
                      <div className={saleStyle.productDetails}>
                        <span>
                          Qty: {formatQuantityWithUnit(item.quantity, unit)}
                        </span>
                        <span>Price: {formatMoney(price)}</span>
                        <span>
                          Subtotal:{" "}
                          {formatLineSubtotal(price, item.quantity, unit)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default CreditLedger;
