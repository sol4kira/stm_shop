import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import styles from "./product.module.css";
import saleStyle from "./sales.module.css";
import { FaTimes, FaTrash } from "react-icons/fa";
import { Plus, RefreshCw } from "lucide-react";
import { API_URL } from "../../client";
import { requestJson } from "../api/request";
import { useMutation } from "../hooks/useMutation";
import { useDialog } from "../hooks/useDialog";
import { matchesSearch } from "../utils/search";
import { getSalePaymentStatus } from "../utils/saleStatus";
import { centsToNumber, formatMoney, toCents } from "../utils/money";
import { formatDisplayDate } from "../utils/dates";
import {
    DEFAULT_UNIT,
    formatLineSubtotal,
    formatQuantitiesByUnit,
    formatQuantityWithUnit,
    isValidQuantityForUnit,
    quantityStep,
    quantityValidationMessage,
    unitAbbreviation,
    unitName,
} from "../utils/units";
import {
    formatRemainingStock,
    isCreditBlockedByDebt,
    isSaleLineValid,
    saleExceedsStock,
    salePayloadItems,
    saleTotalCents,
} from "../utils/saleForm";
import toast from "react-hot-toast";

function Sales(){
    const [modal, showModal] = useState(false);
    const [customers, setCustomer] = useState([]);
    const [customerId, setCustomerId] = useState("");
    const [allProducts, setAllProducts] = useState([]);
    const [productInput, setProductInput] = useState([{ productId: "", productName: "", quantity: "", salePrice: "" }]);
    const [selectedProductId, setSelectedProductId] = useState("");
    const [sales, setSales]= useState([]);
    const [settings, setSettings] = useState({ maxCustomerDebt: 50000 });
    const [outstandingDebt, setOutstandingDebt] = useState(null);
    const [payment,setPayment]= useState({ salePaymentAmount:"", salePaymentType: "cash" });
    const [selectedSales, setSelectedSales] = useState(null);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [detailsLoadingId, setDetailsLoadingId] = useState(null);
    const [searchTerm, setSearchTerm] = useState("");
    const [filterBy, setFilterBy] = useState("date");
    const [paymentFilter, setPaymentFilter] = useState("");
    const [readError, setReadError] = useState("");
    const readAbortRef = useRef(null);
    const detailAbortRef = useRef(null);
    const autoOpenedRef = useRef(false);
    const [searchParams, setSearchParams] = useSearchParams();
    const saleMutation = useMutation();
    const isSubmitting = saleMutation.pending;

    useEffect(() => {
        return () => {
            readAbortRef.current?.abort();
            detailAbortRef.current?.abort();
        };
    }, []);

    const fetchCustomers = useCallback(async () => {
        try {
            const data = await requestJson(`${API_URL}/api/customer`);
            setCustomer(Array.isArray(data) ? data : []);
        } catch (error) {
            if (error?.aborted) return;
            toast.error("Failed to load customers");
        }
    }, []);
    const fetchProducts = useCallback(async () => {
        try {
            const data = await requestJson(`${API_URL}/api/products`);
            setAllProducts(Array.isArray(data) ? data : []);
        } catch (error) {
            if (error?.aborted) return;
            toast.error("Failed to load products");
        }
    }, []);
    const fetchSettings = useCallback(async () => {
        try {
            const data = await requestJson(`${API_URL}/api/settings`);
            const maxCustomerDebt = Number(data?.maxCustomerDebt);
            setSettings({
                maxCustomerDebt: Number.isFinite(maxCustomerDebt)
                    ? maxCustomerDebt
                    : 50000,
            });
        } catch (error) {
            if (error?.aborted) return;
            setSettings({ maxCustomerDebt: 50000 });
            toast.error("Failed to load settings");
        }
    }, []);

    useEffect(() => {
        if (!modal) return;
        const numericId = Number(customerId || 0);
        if (!Number.isFinite(numericId) || numericId <= 0) return;
        const controller = new AbortController();
        requestJson(`${API_URL}/api/sale-credit/outstanding/${numericId}`, {
            signal: controller.signal,
        })
            .then((data) => {
                if (controller.signal.aborted) return;
                const debt = Number(data?.outstandingDebt);
                setOutstandingDebt(Number.isFinite(debt) ? debt : null);
            })
            .catch((error) => {
                if (error?.aborted || controller.signal.aborted) return;
                setOutstandingDebt(null);
                toast.error("Failed to load customer outstanding debt");
            });
        return () => controller.abort();
    }, [customerId, modal]);

    const fetchSales = async () => {
        readAbortRef.current?.abort();
        const controller = new AbortController();
        readAbortRef.current = controller;
        setLoading(true);
        setReadError("");
        try {
            const data = await requestJson(`${API_URL}/api/sales`, {
                signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            setSales(Array.isArray(data) ? data : []);
            setLoaded(true);
        } catch (error) {
            if (error?.aborted || controller.signal.aborted) return;
            setReadError("Could not load sales. Check the connection, then press Refresh.");
            toast.error("Failed to load sales");
        } finally {
            if (readAbortRef.current === controller) {
                readAbortRef.current = null;
                setLoading(false);
            }
        }
    };
    const refreshAll = async () => {
        await Promise.all([fetchSales(), fetchCustomers(), fetchProducts()]);
    };
    const resetForm = useCallback(() => {
        setProductInput([{ productId: "", productName: "", quantity: "", salePrice: "" }]);
        setPayment({ salePaymentType: "cash", salePaymentAmount: "" });
        setSelectedProductId("");
        setCustomerId("");
        setOutstandingDebt(null);
    }, []);
    const resetSaleMutation = saleMutation.reset;
    const productFor = (productId) =>
        allProducts.find((p) => String(p.productId) === String(productId));
    const unitFor = (productId) => productFor(productId)?.productUnit || DEFAULT_UNIT;
    const openAddModal = useCallback(async () => {
        resetSaleMutation();
        resetForm();
        showModal(true);
        await Promise.all([fetchCustomers(), fetchProducts(), fetchSettings()]);
    }, [fetchCustomers, fetchProducts, fetchSettings, resetForm, resetSaleMutation]);

    // Dashboard's "New sale" CTA lands here with ?new=1; open the add modal
    // once, then drop the flag so a refresh does not reopen it.
    useEffect(() => {
        if (searchParams.get("new") !== "1") {
            autoOpenedRef.current = false;
            return;
        }
        if (autoOpenedRef.current) return;
        autoOpenedRef.current = true;
        void openAddModal();
        const next = new URLSearchParams(searchParams);
        next.delete("new");
        setSearchParams(next, { replace: true });
    }, [searchParams, setSearchParams, openAddModal]);

    const sortedSales = [...sales].sort((a, b) => {
        if (filterBy === "name") return (a.customerName || "").localeCompare(b.customerName || "");
        if (filterBy === "amount") return Number(a.saleTotalAmount || 0) - Number(b.saleTotalAmount || 0);
        if (filterBy === "id") return Number(a.saleId || 0) - Number(b.saleId || 0);
        return String(b.saleDate || "").localeCompare(String(a.saleDate || ""));
    });

    const visibleSales = sortedSales.filter((item) => {
        const matchesText = matchesSearch(searchTerm, [
            item.saleId,
            item.saleDate,
            formatDisplayDate(item.saleDate),
            item.customerName,
            item.saleTotalAmount,
            item.salePaymentType,
        ]);
        const matchesPayment = paymentFilter === "" || item.salePaymentType === paymentFilter;
        return matchesText && matchesPayment;
    });

    const detailSale = selectedSales?.sales?.[0];
    const detailPaymentDates = selectedSales
        ? [...new Set([
            ...(selectedSales.payment || []).map((row) => row.salePaymentDate),
            ...(selectedSales.creditPayments || []).map((row) => row.paymentDate),
        ].filter(Boolean))]
        : [];

    const addProduct = () => {
        const selected = productFor(selectedProductId);
        if (!selected) return;
        if (productInput.find(p => String(p.productId) === String(selected.productId))) return;
        setProductInput([...productInput.filter(p => p.productId), {
            productId: selected.productId,
            productName: selected.productName,
            quantity: "",
            salePrice: Number(selected.productSellingPrice ?? 0)
        }]);
        setSelectedProductId("");
    };
    const removeProduct = (productId) => {
        const next = productInput.filter(p => p.productId !== productId);
        setProductInput(next.length ? next : [{ productId: "", productName: "", quantity: "", salePrice: "" }]);
    };
    const handleItemChange = (index, field, value) => {
        setProductInput((prev) =>
            prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
        );
    };
    const closeModal = () => {
        if (isSubmitting) return;
        showModal(false);
        resetSaleMutation();
    };
    const { dialogRef: saleDialogRef, overlayHandlers: saleOverlayHandlers } = useDialog(
        modal,
        closeModal,
        isSubmitting
    );

    // Totals are summed per line in cents so 10.10 * 3 is exactly 30.30, and
    // meter quantities round the same way the backend rounds them.
    const productRows = productInput.filter(item => item.productId);
    const totalCents = saleTotalCents(productRows, unitFor);
    const totalSaleAmount = centsToNumber(totalCents);
    const paidInput = String(payment.salePaymentAmount ?? "").trim();
    const paidCents = paidInput === "" ? 0 : toCents(paidInput);
    const creditCents = paidCents === null ? 0 : Math.max(totalCents - paidCents, 0);

    // Walk-in is customerId 0. It is a real row, not a fallback, so credit
    // sales only accept a registered customer (id 1 and up).
    const numericCustomerId = Number(customerId || 0);
    const maxCustomerDebt = Number(settings.maxCustomerDebt) || 0;
    const numericOutstandingDebt = Number(outstandingDebt);
    const hasOutstandingDebt =
        numericCustomerId > 0 &&
        outstandingDebt !== null &&
        Number.isFinite(numericOutstandingDebt);
    const debtOverLimit =
        hasOutstandingDebt && numericOutstandingDebt > maxCustomerDebt;
    const creditBlocked = isCreditBlockedByDebt({
        outstandingDebt: outstandingDebt ?? 0,
        maxCustomerDebt: settings.maxCustomerDebt,
        creditCents,
    });
    const hasCustomerError = payment.salePaymentType === "credit" && numericCustomerId <= 0;
    const hasPaymentError =
        paidCents === null ||
        paidCents > totalCents ||
        (payment.salePaymentType !== "credit" && paidCents !== totalCents);
    // A row is submittable only with a quantity valid for its unit above 0
    // and a valid price; totals, the stock check and the payload share this.
    const validItems = productRows.filter(item => isSaleLineValid(item, unitFor(item.productId)));
    const hasItemError = productRows.some(item => !isSaleLineValid(item, unitFor(item.productId)));
    const hasStockError = validItems.some(item =>
        saleExceedsStock(item, productFor(item.productId), unitFor(item.productId))
    );

    const submitSale = async () => {
        if (isSubmitting || hasStockError || hasItemError || hasPaymentError || hasCustomerError || creditBlocked) return;
        const items = validItems;
        if (items.length === 0) {
            toast.error("Add at least one valid item");
            return;
        }
        const result = await saleMutation.run(`${API_URL}/api/sales`, {
            method: "POST",
            body: {
                customerId: numericCustomerId,
                items: salePayloadItems(items, unitFor),
                payment: { salePaymentType: payment.salePaymentType, salePaymentAmount: centsToNumber(paidCents) },
            },
            requestPrefix: "sale",
        });
        if (!result.ok) {
            if (!result.aborted && !result.skipped) toast.error(result.error);
            return;
        }
        showModal(false);
        resetForm();
        saleMutation.reset();
        await fetchSales();
        toast.success(result.data?.idempotent ? 'Sale already recorded' : 'Sale created successfully');
    };

    const closeDetails = () => {
        detailAbortRef.current?.abort();
        setSelectedSales(null);
    };
    const { dialogRef: detailsDialogRef, overlayHandlers: detailsOverlayHandlers } = useDialog(
        Boolean(selectedSales),
        closeDetails,
        false
    );

    const openDetails = async (saleId) => {
        detailAbortRef.current?.abort();
        const controller = new AbortController();
        detailAbortRef.current = controller;
        setDetailsLoadingId(saleId);
        try {
            const data = await requestJson(`${API_URL}/api/sales/${saleId}`, {
                signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            setSelectedSales(data);
            if (customers.length === 0) void fetchCustomers();
            if (allProducts.length === 0) void fetchProducts();
        } catch (error) {
            if (error?.aborted || controller.signal.aborted) return;
            toast.error(error.message || "Failed to load sale details");
        } finally {
            if (detailAbortRef.current === controller) {
                detailAbortRef.current = null;
                setDetailsLoadingId(null);
            }
        }
    };

    return(
        <div>
            <div className={styles.top}>
                <div>
                    <h1 className={styles.title}>Sales</h1>
                </div>
                <div className={styles.topActions}>
                    <button type="button" className={styles.addButton} onClick={openAddModal}>
                        <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
                        <span>Add sale</span>
                    </button>
                    <button type="button" className={styles.iconButton} onClick={refreshAll} disabled={loading} aria-busy={loading} aria-label="Refresh sales" title="Refresh sales">
                        <RefreshCw size={18} strokeWidth={1.8} aria-hidden="true" className={loading ? styles.spinning : undefined} />
                    </button>
                </div>
            </div>

            <div className={styles.adjust}>
                <div className={styles.searchField}>
                    <input type="text" placeholder="Search customer, date, amount..." aria-label="Search sales" className={styles.search} value={searchTerm} onChange={(e)=>setSearchTerm(e.target.value)}/>
                    <span className={styles.searchLabel} aria-hidden="true">Search sales</span>
                </div>
                <div className={styles.filterGroup}>
                    <select className={styles.filter} value={filterBy} aria-label="Sort sales" onChange={(e) => setFilterBy(e.target.value)}>
                        <option value="date">Sort by date</option>
                        <option value="name">Name</option>
                        <option value="amount">Amount</option>
                        <option value="id">ID</option>
                    </select>
                    <select className={styles.filter} value={paymentFilter} aria-label="Filter by payment type" onChange={(e) => setPaymentFilter(e.target.value)}>
                        <option value="">All payments</option>
                        <option value="cash">Cash</option>
                        <option value="mobile_banking">Mobile Banking</option>
                        <option value="credit">Credit</option>
                    </select>
                </div>
            </div>

            {readError && <p className={styles.errorBanner} role="alert">{readError}</p>}

            {modal && <div className={styles.overlay} {...saleOverlayHandlers}>
                <div ref={saleDialogRef} className={styles.model} role="dialog" aria-modal="true" aria-label="Add sale" aria-busy={isSubmitting}>
                    <div className={styles.modelHeder}>
                        <h4>Add sale</h4>
                        <button onClick={closeModal} type="button" disabled={isSubmitting} aria-label="Close"><FaTimes/></button>
                    </div>
                    <div className={styles.modelForm}>
                        <label className={styles.productName} htmlFor="name">Customer Name</label>
                        <select className={styles.proName} name="name" id="name" value={customerId} onChange={(e)=>{
                            setCustomerId(e.target.value);
                            setOutstandingDebt(null);
                        }}>
                            <option value="">Walk-in / Select customer</option>
                            {customers.map(c=> <option key={c.customerId} value={c.customerId}>{c.customerName}</option>)}
                        </select>
                        {hasOutstandingDebt && (
                            <div className={saleStyle.debtSummary}>
                                <p className={saleStyle.debtLine}>
                                    Outstanding debt: {formatMoney(numericOutstandingDebt)}
                                </p>
                                {debtOverLimit && (
                                    <p className={saleStyle.debtWarning} role="alert">
                                        Outstanding debt is above the {formatMoney(maxCustomerDebt)} limit. Collect a payment before a new credit sale.
                                    </p>
                                )}
                            </div>
                        )}

                        <label>Product</label>
                        <div className={saleStyle.adjust}>
                            <select value={selectedProductId} aria-label="Select product" onChange={(e) => setSelectedProductId(e.target.value)}>
                                <option value="">Select product</option>
                                {allProducts.filter(p => Number(p.productQuantity) > 0 || Number(p.isActive) === 1).map(p => (
                                    <option key={p.productId} value={p.productId}>{p.productName}</option>
                                ))}
                            </select>
                            <button type="button" className={saleStyle.addBtn} onClick={addProduct} aria-label="Add item" title="Add item"><Plus size={16} strokeWidth={2.2} aria-hidden="true"/></button>
                        </div>

                        {productInput.map((item, index) => {
                            if (!item.productId) return null;
                            const unit = unitFor(item.productId);
                            const product = productFor(item.productId);
                            const quantityInvalid = item.quantity !== "" && !isValidQuantityForUnit(item.quantity, unit);
                            const exceedsStock = saleExceedsStock(item, product, unit);
                            return (
                                <div key={item.productId} className={saleStyle.productRow}>
                                    <span>
                                        {item.productName}
                                        <em className={saleStyle.unitTag}> ({unitName(unit)})</em>
                                    </span>
                                    <input type="number" min="0" step={quantityStep(unit)} placeholder={`Qty (${unitAbbreviation(unit)})`} aria-label={`Quantity in ${unitName(unit)}`} value={item.quantity} onChange={(e) => handleItemChange(index, "quantity", e.target.value)} />
                                    <input type="number" min="0" step="0.01" placeholder="Price" aria-label="Sale price" value={item.salePrice} onChange={(e) => handleItemChange(index, "salePrice", e.target.value)} />
                                    <button type="button" className={saleStyle.removeBtn} onClick={() => removeProduct(item.productId)} aria-label="Remove product" title="Remove product"><FaTrash size={14} aria-hidden="true"/></button>
                                    {quantityInvalid && <p className={saleStyle.fieldError}>{quantityValidationMessage(unit)}</p>}
                                    {exceedsStock && <p className={saleStyle.fieldError}>Only {formatQuantityWithUnit(product.productQuantity, unit)} in stock</p>}
                                    {isValidQuantityForUnit(item.quantity, unit) && Number(item.quantity) > 0 && (
                                        <p className={saleStyle.remainingStock}>
                                            Remaining: {formatRemainingStock(product.productQuantity, item.quantity, unit)}
                                        </p>
                                    )}
                                </div>
                            );
                        })}

                        <label htmlFor="paymentMethod">Payment Method</label>
                        <select id="paymentMethod" value={payment.salePaymentType} onChange={(e)=>setPayment({...payment,salePaymentType: e.target.value})}>
                            <option value="cash">Cash</option>
                            <option value="mobile_banking">Mobile Banking</option>
                            <option value="credit">Credit</option>
                        </select>
                        <label htmlFor="payedAmount">Paid amount</label>
                        <input type="text" id="payedAmount" value={payment.salePaymentAmount} onChange={(e)=>setPayment({...payment,salePaymentAmount:e.target.value})}/>
                        {payment.salePaymentType === "credit" && (
                            <div className={saleStyle.creditSection}>
                                <p className={saleStyle.creditTitle}>Credit details</p>
                                <label htmlFor="creditAmount">Credit amount</label>
                                <input type="text" id="creditAmount" value={centsToNumber(creditCents)} readOnly />
                            </div>
                        )}
                        {hasItemError && <p style={{ color: "#b42318", fontSize: "12px" }}>Each item needs a quantity valid for its unit and a valid price</p>}
                        {hasPaymentError && <p style={{ color: "#b42318", fontSize: "12px" }}>{payment.salePaymentType === "credit" ? `Paid amount cannot exceed the total (${formatMoney(totalSaleAmount)})` : `Paid amount must equal total amount (${formatMoney(totalSaleAmount)})`}</p>}
                        {hasCustomerError && <p style={{ color: "#b42318", fontSize: "12px" }}>Select a registered customer for credit sales</p>}
                        {creditBlocked && <p className={saleStyle.debtWarning} role="alert">Outstanding debt exceeds the limit. Collect a payment before a new credit sale.</p>}
                        {saleMutation.error && <p className={styles.errorBanner} role="alert">{saleMutation.error}</p>}
                        <p className={saleStyle.total}>Total: {formatMoney(totalSaleAmount)}</p>
                        <p className={saleStyle.balanceDue}>Balance due: {formatMoney(centsToNumber(creditCents))}</p>
                    </div>
                    <button type="button" className={saleStyle.submit} disabled={isSubmitting || hasStockError || hasItemError || hasPaymentError || hasCustomerError || creditBlocked} onClick={submitSale}>{isSubmitting ? "Saving..." : "Save sale"}</button>
                </div>
            </div>}

            <div className={styles.tableWrap}>
            <table className={styles.table}>
                <thead className={styles.header}>
                    <tr>
                        <th className={styles.names}>ID</th>
                        <th className={styles.names}>Customer</th>
                        <th className={styles.names}>Date</th>
                        <th className={styles.names}>Amount</th>
                        <th className={styles.names}>Payment</th>
                        <th className={styles.names}>Status</th>
                    </tr>
                </thead>
                <tbody className={styles.body}>
                    {visibleSales.map(item =>(
                        <tr key={item.saleId} className={styles.row}>
                            <td className={styles.att}>
                                <button type="button" className={styles.rowButton} onClick={() => openDetails(item.saleId)}>
                                    {item.saleId}
                                </button>
                            </td>
                            <td className={styles.att}>{item.customerName || "Walk-in"}</td>
                            <td className={styles.att}>{formatDisplayDate(item.saleDate)}{detailsLoadingId === item.saleId ? " (loading...)" : ""}</td>
                            <td className={styles.att}>{formatMoney(item.saleTotalAmount)}</td>
                            <td className={styles.att}>{item.salePaymentType}</td>
                            <td className={styles.att}>{getSalePaymentStatus(item)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            </div>
            {!loading && loaded && sales.length === 0 && <p className={styles.emptyState}>No sales found.</p>}
            {!loading && loaded && sales.length > 0 && visibleSales.length === 0 && <p className={styles.emptyState}>No sales match your search.</p>}
            {!loaded && !loading && <p className={styles.emptyState}>Click Refresh to load sales.</p>}

            {selectedSales && (
            <div className={styles.overlay} {...detailsOverlayHandlers}>
                <div ref={detailsDialogRef} className={styles.model} role="dialog" aria-modal="true" aria-label="Sale details">
                    <button onClick={closeDetails} className={styles.closeBtn} type="button" aria-label="Close"><FaTimes/></button>
                    <h3>Sale details</h3>
                    <div className={styles.modelForm}>
                        <label>Sale date</label>
                        <input value={formatDisplayDate(detailSale?.saleDate)} disabled/>
                        <label>Payment method</label>
                        <input value={selectedSales.payment?.[0]?.salePaymentType || ""} disabled/>
                        <label>Sale total</label>
                        <input value={formatMoney(detailSale?.saleTotalAmount)} disabled/>
                        <label>Payment date(s)</label>
                        <input value={detailPaymentDates.map(formatDisplayDate).join(", ") || "—"} disabled/>
                        <label>Quantity</label>
                        <input value={formatQuantitiesByUnit((selectedSales.items || []).map((item) => ({ quantity: item.quantity, unit: item.productUnit || productFor(item.ProductId)?.productUnit })))} disabled/>
                        <label>Customer name</label>
                        <input value={customers.find(c => String(c.customerId) === String(detailSale?.customerId))?.customerName || "Walk-in"} disabled/>
                        <label>Sale time</label>
                        <input value={detailSale?.saleTime || ""} disabled/>
                        <h4 className={saleStyle.sectionTitle}>Products</h4>
                        <div className={saleStyle.productList}>
                            {(selectedSales.items || []).map((item, index) => {
                                const prod = productFor(item.ProductId);
                                const unit = item.productUnit || prod?.productUnit;
                                return (
                                    <div key={`${item.ProductId}-${index}`} className={saleStyle.productCard}>
                                        <p className={saleStyle.productName}>{prod?.productName || `Product #${item.ProductId}`}</p>
                                        <div className={saleStyle.productDetails}>
                                            <span>Qty: {formatQuantityWithUnit(item.quantity, unit)}</span>
                                            <span>Price: {formatMoney(item.salePrice)}</span>
                                            <span>Subtotal: {formatLineSubtotal(item.salePrice, item.quantity, unit)}</span>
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
    )
}
export default Sales;
