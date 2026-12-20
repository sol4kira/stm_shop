import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "../pages/product.module.css";
import { FaTimes } from "react-icons/fa";
import { RefreshCw } from "lucide-react";
import { API_URL } from "../../client";
import { requestJson } from "../api/request";
import { useMutation } from "../hooks/useMutation";
import { useDialog } from "../hooks/useDialog";
import { centsToNumber, formatMoney, toCents } from "../utils/money";
import { matchesSearch } from "../utils/search";
import toast from "react-hot-toast";

const SEARCH_FIELDS = [
  "partyName",
  "initialAmount",
  "paid",
  "remaining",
  "dueDate",
  "recordId",
];

function readAmounts(config, item) {
  const remaining = Number(item?.[config.creditAmountKey] ?? 0) || 0;
  const originalValue = item?.[config.originalKey];
  const paidValue = item?.[config.paidKey];
  const initialAmount =
    originalValue === undefined || originalValue === null
      ? remaining
      : Number(originalValue) || 0;
  const paid =
    paidValue === undefined || paidValue === null
      ? Math.max(initialAmount - remaining, 0)
      : Number(paidValue) || 0;
  return { initialAmount, paid, remaining };
}

function CreditLedger({ config }) {
  const [credit, setCredit] = useState([]);
  const [parties, setParties] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [filteredBy, setFilteredBy] = useState("date");
  const [payment, setPayment] = useState({ amount: "" });
  const [selectedCredit, setSelectedCredit] = useState(null);
  const [creditHistory, setCreditHistory] = useState(null);
  const [creditPayments, setCreditPayments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [readError, setReadError] = useState("");
  const [historyLoadingId, setHistoryLoadingId] = useState(null);
  const readAbortRef = useRef(null);
  const historyAbortRef = useRef(null);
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

  const { dialogRef: paymentDialogRef, overlayHandlers: paymentOverlayHandlers } =
    useDialog(Boolean(selectedCredit), closePaymentModal, isPaying);
  const { dialogRef: historyDialogRef, overlayHandlers: historyOverlayHandlers } =
    useDialog(Boolean(creditHistory), closeHistoryModal, false);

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
    if (paymentInvalid || isPaying) return;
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

  const sortedCredit = useMemo(() => {
    return [...credit]
      .map((item) => {
        const amounts = readAmounts(config, item);
        const partyName = partyNameFor(item);
        const dueDate = item[config.dueDateKey] || "";
        const recordId = item[config.recordIdKey];
        return {
          item,
          partyName,
          ...amounts,
          dueDate,
          recordId,
          searchFields: {
            partyName,
            initialAmount: amounts.initialAmount,
            paid: amounts.paid,
            remaining: amounts.remaining,
            dueDate,
            recordId,
          },
        };
      })
      .filter((entry) =>
        matchesSearch(
          searchTerm,
          SEARCH_FIELDS.map((key) => entry.searchFields[key])
        )
      )
      .sort((a, b) => {
        if (filteredBy === "name") {
          return a.partyName.localeCompare(b.partyName);
        }
        return String(a.dueDate).localeCompare(String(b.dueDate));
      });
  }, [credit, config, filteredBy, partyNameFor, searchTerm]);

  const selectedAmounts = selectedCredit
    ? readAmounts(config, selectedCredit)
    : null;
  const lastPayment =
    creditPayments.length > 0
      ? creditPayments[creditPayments.length - 1]
      : null;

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
          <option value="date">Sort by due date</option>
          <option value="name">Name</option>
        </select>
      </div>

      {readError && (
        <p className={styles.errorBanner} role="alert">
          {readError}
        </p>
      )}

      <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead className={styles.header}>
          <tr>
            <th className={styles.names}>{config.partyColumnLabel}</th>
            <th className={styles.names}>Initial Amount</th>
            <th className={styles.names}>Paid</th>
            <th className={styles.names}>Remaining</th>
            <th className={styles.names}>Due date</th>
            <th className={styles.names}>{config.recordColumnLabel}</th>
            <th className={styles.names}>Action</th>
          </tr>
        </thead>
        <tbody className={styles.body}>
          {sortedCredit.map(
            ({ item, partyName, initialAmount, paid, remaining, dueDate, recordId }) => {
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
                  <td className={styles.att}>{formatMoney(initialAmount)}</td>
                  <td className={styles.att}>{formatMoney(paid)}</td>
                  <td className={styles.att}>{formatMoney(remaining)}</td>
                  <td className={styles.att}>
                    {dueDate}
                    {isLoadingHistory ? " (loading...)" : ""}
                  </td>
                  <td className={styles.att}>{recordId}</td>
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
      {!loaded && !loading && (
        <p className={styles.emptyState}>{config.initialMessage}</p>
      )}

      {selectedCredit && selectedAmounts && (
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
                    <span>{row.paymentDate}</span>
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
    </div>
  );
}

export default CreditLedger;
