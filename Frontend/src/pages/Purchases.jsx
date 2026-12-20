import { useEffect, useRef, useState } from "react";
import styles from "./product.module.css";
import purchaseStyle from "./sales.module.css";
import { FaTimes, FaTrash } from "react-icons/fa";
import { Plus, RefreshCw } from "lucide-react";
import { API_URL } from "../../client";
import { requestJson } from "../api/request";
import { useMutation } from "../hooks/useMutation";
import { useDialog } from "../hooks/useDialog";
import { matchesSearch } from "../utils/search";
import { centsToNumber, toCents } from "../utils/money";
import { formatDisplayDate, todayIsoDate } from "../utils/dates";
import {
  DEFAULT_UNIT,
  UNIT_OPTIONS,
  formatQuantityWithUnit,
  isValidQuantityForUnit,
  lineTotalCents,
  quantityStep,
  quantityToMilli,
  quantityValidationMessage,
  unitName,
} from "../utils/units";
import toast from "react-hot-toast";

const EMPTY_ITEM = { productId: "", quantity: "", purchasePrice: "" };

function emptyProduct() {
    return {
        productName: "",
        color: "",
        productType: "",
        productDescription: "",
        productPurchasingPrice: 0,
        productSellingPrice: 0,
        productUnit: DEFAULT_UNIT,
        productQuantity: 0,
    };
}

function emptySupplier() {
    return { supplierName: "", supplierPhoneNumber: "" };
}

function Purchase(){
    const [purchase,setPurchase] = useState([]);
    const [items, setItems] = useState([EMPTY_ITEM]);
    const [searchTerm, setSearchTerm] = useState("");
    const [paymentFilter, setPaymentFilter] = useState("");
    const [selectedPurchase, setSelectedPurchase] = useState(null);
    const [filteredBy,setFilteredBy] = useState("date");
    const [showAddModel, setShowAddModel] = useState(false);
    const [supplierId, setSupplierId] = useState("");
    const [product, setProduct] = useState([]);
    const [payment, setPayment] = useState({ purchasePaymentType: "cash", purchasePaymentAmount: "" });
    const [purchaseDate, setPurchaseDate] = useState(todayIsoDate());
    const [newProduct, setNewProduct] = useState(emptyProduct);
    const [newSupplier, setNewSupplier] = useState(emptySupplier);
    const [supplier, setSupplier] = useState([]);
    const [showNewProduct, setShowNewProduct] = useState(false);
    const [showNewSupplier, setShowNewSupplier] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [detailsLoadingId, setDetailsLoadingId] = useState(null);
    const [readError, setReadError] = useState("");
    const readAbortRef = useRef(null);
    const detailAbortRef = useRef(null);
    const purchaseMutation = useMutation();
    const productMutation = useMutation();
    const supplierMutation = useMutation();
    const isSubmitting = purchaseMutation.pending;
    const isSavingProduct = productMutation.pending;
    const isSavingSupplier = supplierMutation.pending;
    const formBusy = isSubmitting || isSavingProduct || isSavingSupplier;

    useEffect(() => {
        return () => {
            readAbortRef.current?.abort();
            detailAbortRef.current?.abort();
        };
    }, []);

    const fetchPurchase = async () => {
        readAbortRef.current?.abort();
        const controller = new AbortController();
        readAbortRef.current = controller;
        setLoading(true);
        setReadError("");
        try {
            const data = await requestJson(`${API_URL}/api/purchase`, {
                signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            setPurchase(Array.isArray(data) ? data : []);
            setLoaded(true);
        } catch (error) {
            if (error?.aborted || controller.signal.aborted) return;
            setReadError("Could not load purchases. Check the connection, then press Refresh.");
            toast.error("Failed to load purchases");
        } finally {
            if (readAbortRef.current === controller) {
                readAbortRef.current = null;
                setLoading(false);
            }
        }
    };
    const fetchProducts = async () => {
        try {
            const data = await requestJson(`${API_URL}/api/products`);
            setProduct(Array.isArray(data) ? data : []);
        } catch (error) {
            if (error?.aborted) return;
            toast.error("Failed to load products");
        }
    };
    const fetchSuppliers = async () => {
        try {
            const data = await requestJson(`${API_URL}/api/supplier`);
            setSupplier(Array.isArray(data) ? data : []);
        } catch (error) {
            if (error?.aborted) return;
            toast.error("Failed to load suppliers");
        }
    };
    const refreshAll = async () => { await Promise.all([fetchPurchase(), fetchProducts(), fetchSuppliers()]); };
    const openAddModel = async () => {
        purchaseMutation.reset();
        productMutation.reset();
        supplierMutation.reset();
        resetForm();
        setShowAddModel(true);
        await Promise.all([fetchProducts(), fetchSuppliers()]);
    };

    const productFor = (productId) =>
        product.find((item) => String(item.productId) === String(productId));
    const unitFor = (productId) => productFor(productId)?.productUnit || DEFAULT_UNIT;

    const handleItemChange = (index, field, value) => {
        setItems((prev) =>
            prev.map((item, i) => {
                if (i !== index) return item;
                if (field === "productId") {
                    const selected = productFor(value);
                    return {
                        ...item,
                        productId: value,
                        purchasePrice: selected ? Number(selected.productPurchasingPrice ?? 0) : "",
                    };
                }
                return { ...item, [field]: value };
            })
        );
    };
    const closeModal = () => {
        if (formBusy) return;
        setShowAddModel(false);
        purchaseMutation.reset();
    };
    const { dialogRef: purchaseDialogRef, overlayHandlers: purchaseOverlayHandlers } = useDialog(
        showAddModel,
        closeModal,
        formBusy
    );
    const resetForm = () => {
        setItems([EMPTY_ITEM]);
        setSupplierId("");
        setPurchaseDate(todayIsoDate());
        setPayment({ purchasePaymentType: "cash", purchasePaymentAmount: "" });
        setShowNewProduct(false);
        setShowNewSupplier(false);
        setNewProduct(emptyProduct());
        setNewSupplier(emptySupplier());
    };

    const productRows = items.filter(item => item.productId);
    const itemIsValid = (item) => {
        const quantityMilli = quantityToMilli(item.quantity, unitFor(item.productId));
        return (
            quantityMilli !== null &&
            quantityMilli > 0 &&
            toCents(item.purchasePrice) !== null
        );
    };
    const validItems = productRows.filter(itemIsValid);
    const hasItemError = productRows.some(item => !itemIsValid(item));
    const hasDateError = !purchaseDate;

    const handleSubmit = async () => {
        if (isSubmitting || hasItemError || hasPaymentError || hasSupplierError || hasDateError) return;
        if (validItems.length === 0) { toast.error("Add at least one valid item"); return; }
        const result = await purchaseMutation.run(`${API_URL}/api/purchase`, {
            method: "POST",
            body: {
                supplierId: Number(supplierId || 0),
                purchaseDate,
                items: validItems.map((i) => ({
                    productId: i.productId,
                    quantity: quantityToMilli(i.quantity, unitFor(i.productId)) / 1000,
                    purchasePrice: i.purchasePrice,
                })),
                payment: { purchasePaymentType: payment.purchasePaymentType, purchasePaymentAmount: centsToNumber(paidCents) },
            },
            requestPrefix: "purchase",
        });
        if (!result.ok) {
            if (!result.aborted && !result.skipped) toast.error(result.error);
            return;
        }
        setShowAddModel(false);
        resetForm();
        purchaseMutation.reset();
        await fetchPurchase();
        toast.success(result.data?.idempotent ? "Purchase already recorded" : "Purchase created successfully");
    };

    // Totals are summed in cents per line so 10.10 * 3 is exactly 30.30, and
    // meter quantities round the same way the backend rounds them.
    const totalCents = productRows.reduce((sum, item) => {
        const priceCents = toCents(item.purchasePrice);
        const quantityMilli = quantityToMilli(item.quantity, unitFor(item.productId));
        if (priceCents === null || quantityMilli === null || quantityMilli <= 0) return sum;
        return sum + (lineTotalCents(priceCents, quantityMilli) ?? 0);
    }, 0);
    const totalAmount = centsToNumber(totalCents);
    const paidInput = String(payment.purchasePaymentAmount ?? "").trim();
    const paidCents = paidInput === "" ? 0 : toCents(paidInput);
    const creditCents = paidCents === null ? 0 : Math.max(totalCents - paidCents, 0);
    const hasPaymentError =
        paidCents === null ||
        paidCents > totalCents ||
        (payment.purchasePaymentType !== "credit" && paidCents !== totalCents);
    // There is no walk-in supplier: every purchase must name a registered one.
    const hasSupplierError = Number(supplierId || 0) <= 0;

    const closeDetails = () => {
        detailAbortRef.current?.abort();
        setSelectedPurchase(null);
    };
    const { dialogRef: detailsDialogRef, overlayHandlers: detailsOverlayHandlers } = useDialog(
        Boolean(selectedPurchase),
        closeDetails,
        false
    );

    const openDetails = async (purchaseId) => {
        detailAbortRef.current?.abort();
        const controller = new AbortController();
        detailAbortRef.current = controller;
        setDetailsLoadingId(purchaseId);
        try {
            const data = await requestJson(`${API_URL}/api/purchase/${purchaseId}`, {
                signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            setSelectedPurchase(data);
            if (product.length === 0) void fetchProducts();
            if (supplier.length === 0) void fetchSuppliers();
        } catch (error) {
            if (error?.aborted || controller.signal.aborted) return;
            toast.error(error.message || "Failed to load purchase details");
        } finally {
            if (detailAbortRef.current === controller) {
                detailAbortRef.current = null;
                setDetailsLoadingId(null);
            }
        }
    };

    const saveNewProduct = async () => {
        if (!isValidQuantityForUnit(newProduct.productQuantity, newProduct.productUnit)) {
            productMutation.setError(quantityValidationMessage(newProduct.productUnit));
            return;
        }
        const result = await productMutation.run(`${API_URL}/api/products`, {
            method: "POST",
            body: newProduct,
            requestPrefix: "product-inline",
        });
        if (!result.ok) {
            if (!result.aborted && !result.skipped) toast.error(result.error);
            return;
        }
        setNewProduct(emptyProduct());
        setShowNewProduct(false);
        productMutation.reset();
        await fetchProducts();
        toast.success("Product added");
    };

    const saveNewSupplier = async () => {
        const result = await supplierMutation.run(`${API_URL}/api/supplier`, {
            method: "POST",
            body: newSupplier,
            requestPrefix: "supplier-inline",
        });
        if (!result.ok) {
            if (!result.aborted && !result.skipped) toast.error(result.error);
            return;
        }
        const createdId = result.data?.supplierId ?? result.data?.supplier_id;
        setNewSupplier(emptySupplier());
        setShowNewSupplier(false);
        supplierMutation.reset();
        await fetchSuppliers();
        if (createdId !== undefined && createdId !== null) setSupplierId(String(createdId));
        toast.success("Supplier added");
    };

    const sortedPurchases = [...purchase].sort((a, b) => {
        if (filteredBy === "date") return new Date(b.purchaseDate) - new Date(a.purchaseDate);
        if (filteredBy === "name") return (a.supplierName || "").localeCompare(b.supplierName || "");
        if (filteredBy === "amount") return Number(b.purchaseTotalAmount || 0) - Number(a.purchaseTotalAmount || 0);
        if (filteredBy === "id") return Number(a.purchaseId || 0) - Number(b.purchaseId || 0);
        return 0;
    });

    const visiblePurchases = sortedPurchases.filter((item) => {
        const matchesText = matchesSearch(searchTerm, [
            item.purchaseId,
            item.purchaseDate,
            formatDisplayDate(item.purchaseDate),
            item.supplierName,
            item.purchaseTotalAmount,
            item.purchasePaymentType,
        ]);
        const matchesPayment = paymentFilter === "" || item.purchasePaymentType === paymentFilter;
        return matchesText && matchesPayment;
    });

    const detailPurchase = selectedPurchase?.purchase?.[0];
    const detailPaymentDates = selectedPurchase
        ? [...new Set([
            ...(selectedPurchase.payment || []).map((row) => row.purchasePaymentDate),
            ...(selectedPurchase.creditPayments || []).map((row) => row.paymentDate),
        ].filter(Boolean))]
        : [];

    return(
        <div>
            <div className={styles.top}>
                <div>
                    <h1 className={styles.title}>Purchases</h1>
                </div>
                <div className={styles.topActions}>
                    <button type="button" className={styles.addButton} onClick={openAddModel}>
                        <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
                        <span>Add purchase</span>
                    </button>
                    <button type="button" className={styles.iconButton} onClick={refreshAll} disabled={loading} aria-busy={loading} aria-label="Refresh purchases" title="Refresh purchases">
                        <RefreshCw size={18} strokeWidth={1.8} aria-hidden="true" className={loading ? styles.spinning : undefined} />
                    </button>
                </div>
            </div>

            <div className={styles.adjust}>
                <div className={styles.searchField}>
                    <input type="text" placeholder="Search supplier, date, amount..." aria-label="Search purchases" className={styles.search} value={searchTerm} onChange={(e)=>setSearchTerm(e.target.value)}/>
                    <span className={styles.searchLabel} aria-hidden="true">Search purchases</span>
                </div>
                <div className={styles.filterGroup}>
                    <select className={styles.filter} value={filteredBy} aria-label="Sort purchases" onChange={(e) => setFilteredBy(e.target.value)}>
                        <option value="date">Sort by date</option>
                        <option value="name">Supplier</option>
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

            {showAddModel && <div className={styles.overlay} {...purchaseOverlayHandlers}>
                <div ref={purchaseDialogRef} className={styles.model} role="dialog" aria-modal="true" aria-label="Add purchase" aria-busy={formBusy}>
                    <div className={styles.modelHeder}>
                        <h4>Add purchase</h4>
                        <button onClick={closeModal} type="button" disabled={formBusy} aria-label="Close"><FaTimes/></button>
                    </div>
                    <div className={styles.modelForm}>
                        <label className={styles.productName} htmlFor="purchase-supplier">Supplier Name</label>
                        <div className={purchaseStyle.selectRow}>
                            <select id="purchase-supplier" name="purchase-supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                                <option value="">Select supplier</option>
                                {supplier.map(s=> (<option key={s.supplierId} value={s.supplierId}>{s.supplierName}</option>))}
                            </select>
                            <button
                                type="button"
                                className={styles.iconButton}
                                onClick={() => setShowNewSupplier((open) => !open)}
                                aria-label={showNewSupplier ? "Close new supplier form" : "New supplier"}
                                title={showNewSupplier ? "Close new supplier form" : "New supplier"}
                                aria-expanded={showNewSupplier}
                            >
                                {showNewSupplier ? <FaTimes size={16} aria-hidden="true"/> : <Plus size={18} aria-hidden="true"/>}
                            </button>
                        </div>
                        {showNewSupplier && (
                            <div className={purchaseStyle.inlineCard}>
                                <button type="button" className={purchaseStyle.inlineClose} onClick={() => setShowNewSupplier(false)} aria-label="Close new supplier form" title="Close"><FaTimes size={14} aria-hidden="true"/></button>
                                <p className={purchaseStyle.inlineTitle}>New supplier</p>
                                <input placeholder="Supplier name" aria-label="New supplier name" value={newSupplier.supplierName} onChange={(e) => setNewSupplier({ ...newSupplier, supplierName: e.target.value })} />
                                <input placeholder="Phone number" aria-label="New supplier phone number" value={newSupplier.supplierPhoneNumber} onChange={(e) => setNewSupplier({ ...newSupplier, supplierPhoneNumber: e.target.value })} />
                                <button type="button" className={styles.saveNewBtn} disabled={isSavingSupplier} onClick={() => void saveNewSupplier()}>{isSavingSupplier ? "Saving..." : "Save supplier"}</button>
                                {supplierMutation.error && <p className={styles.errorBanner} role="alert">{supplierMutation.error}</p>}
                            </div>
                        )}

                        <label htmlFor="purchase-date">Purchase date</label>
                        <input id="purchase-date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />

                        <label>Products</label>
                        <div className={purchaseStyle.selectRow}>
                            <select value="" aria-label="Add product to purchase" onChange={(e) => {
                                if (!e.target.value) return;
                                const existing = items.find(i => String(i.productId) === String(e.target.value));
                                if (existing) return;
                                const selected = productFor(e.target.value);
                                setItems([...items.filter(i=>i.productId), { productId: e.target.value, quantity: "", purchasePrice: selected ? Number(selected.productPurchasingPrice ?? 0) : "" }]);
                            }}>
                                <option value="">Select product</option>
                                {product.map(p => (<option key={p.productId} value={p.productId}>{p.productName}</option>))}
                            </select>
                            <button
                                type="button"
                                className={styles.iconButton}
                                onClick={() => setShowNewProduct((open) => !open)}
                                aria-label={showNewProduct ? "Close new product form" : "New product"}
                                title={showNewProduct ? "Close new product form" : "New product"}
                                aria-expanded={showNewProduct}
                            >
                                {showNewProduct ? <FaTimes size={16} aria-hidden="true"/> : <Plus size={18} aria-hidden="true"/>}
                            </button>
                        </div>

                        {showNewProduct && (
                            <div className={purchaseStyle.inlineCard}>
                                <button type="button" className={purchaseStyle.inlineClose} onClick={() => setShowNewProduct(false)} aria-label="Close new product form" title="Close"><FaTimes size={14} aria-hidden="true"/></button>
                                <p className={purchaseStyle.inlineTitle}>New product</p>
                                <input placeholder="Product name" aria-label="New product name" value={newProduct.productName} onChange={(e) => setNewProduct({...newProduct, productName: e.target.value})} />
                                <input placeholder="Product type" aria-label="New product type" value={newProduct.productType} onChange={(e) => setNewProduct({...newProduct, productType: e.target.value})} />
                                <input placeholder="Description" aria-label="New product description" value={newProduct.productDescription} onChange={(e) => setNewProduct({...newProduct, productDescription: e.target.value})} />
                                <input type="number" min="0" step="0.01" placeholder="Purchase price" aria-label="New product purchase price" value={newProduct.productPurchasingPrice} onChange={(e) => setNewProduct({...newProduct, productPurchasingPrice: e.target.value})} />
                                <input type="number" min="0" step="0.01" placeholder="Selling price" aria-label="New product selling price" value={newProduct.productSellingPrice} onChange={(e) => setNewProduct({...newProduct, productSellingPrice: e.target.value})} />
                                <label htmlFor="inline-product-unit">Unit</label>
                                <select id="inline-product-unit" value={newProduct.productUnit} aria-describedby="inline-product-quantity-hint" onChange={(e) => setNewProduct({...newProduct, productUnit: e.target.value})}>
                                    {UNIT_OPTIONS.map((option) => (<option key={option.code} value={option.code}>{option.label}</option>))}
                                </select>
                                <input id="inline-product-quantity" type="number" min="0" step={quantityStep(newProduct.productUnit)} placeholder={`Quantity (${newProduct.productUnit})`} aria-label={`New product quantity in ${unitName(newProduct.productUnit)}`} aria-describedby="inline-product-quantity-hint" value={newProduct.productQuantity} onChange={(e) => setNewProduct({...newProduct, productQuantity: e.target.value})} />
                                <p id="inline-product-quantity-hint" className={styles.fieldHint}>{quantityValidationMessage(newProduct.productUnit)}</p>
                                <button type="button" className={styles.saveNewBtn} disabled={isSavingProduct} onClick={() => void saveNewProduct()}>{isSavingProduct ? "Saving..." : "Save product"}</button>
                                {productMutation.error && <p className={styles.errorBanner} role="alert">{productMutation.error}</p>}
                            </div>
                        )}

                        {items.map((item, index) => {
                            if (!item.productId) return null;
                            const unit = unitFor(item.productId);
                            const quantityInvalid = item.quantity !== "" && !isValidQuantityForUnit(item.quantity, unit);
                            return (
                                <div key={`${item.productId}-${index}`} className={purchaseStyle.productRow}>
                                    <span>
                                        {productFor(item.productId)?.productName}
                                        <em className={purchaseStyle.unitTag}> ({unitName(unit)})</em>
                                    </span>
                                    <input type="number" min="0" step={quantityStep(unit)} placeholder={`Qty (${unit})`} aria-label={`Quantity in ${unitName(unit)}`} value={item.quantity} onChange={(e) => handleItemChange(index, "quantity", e.target.value)} />
                                    <input type="number" min="0" step="0.01" placeholder="Price" aria-label="Purchase price" value={item.purchasePrice} onChange={(e) => handleItemChange(index, "purchasePrice", e.target.value)} />
                                    <button onClick={() => { const next = items.filter((_, i) => i !== index); setItems(next.length ? next : [EMPTY_ITEM]); }} type="button" className={purchaseStyle.removeBtn} aria-label="Remove product" title="Remove product"><FaTrash size={14} aria-hidden="true"/></button>
                                    {quantityInvalid && <p className={purchaseStyle.fieldError}>{quantityValidationMessage(unit)}</p>}
                                </div>
                            );
                        })}

                        <label htmlFor="paymentMethod">Payment Method</label>
                        <select id="paymentMethod" value={payment.purchasePaymentType} onChange={(e) => setPayment({...payment, purchasePaymentType: e.target.value})}>
                            <option value="cash">Cash</option>
                            <option value="mobile_banking">Mobile Banking</option>
                            <option value="credit">Credit</option>
                        </select>
                        <label htmlFor="payedAmount">Paid amount</label>
                        <input type="text" id="payedAmount" value={payment.purchasePaymentAmount} onChange={(e) => setPayment({...payment, purchasePaymentAmount: e.target.value})} />
                        {payment.purchasePaymentType === "credit" && (
                            <div className={purchaseStyle.creditSection}>
                                <p className={purchaseStyle.creditTitle}>Credit details</p>
                                <label htmlFor="creditAmount">Credit amount</label>
                                <input type="text" id="creditAmount" value={centsToNumber(creditCents)} readOnly />
                            </div>
                        )}
                        {hasItemError && <p style={{ color: "#b42318", fontSize: "12px" }}>Each item needs a quantity valid for its unit and a valid price</p>}
                        {hasDateError && <p style={{ color: "#b42318", fontSize: "12px" }}>Choose the purchase date</p>}
                        {hasPaymentError && <p style={{ color: "#b42318", fontSize: "12px" }}>{payment.purchasePaymentType === "credit" ? `Paid amount cannot exceed the total (${totalAmount})` : `Paid amount must equal total amount (${totalAmount})`}</p>}
                        {hasSupplierError && <p style={{ color: "#b42318", fontSize: "12px" }}>Select the supplier for this purchase</p>}
                        {purchaseMutation.error && <p className={styles.errorBanner} role="alert">{purchaseMutation.error}</p>}
                        <p className={purchaseStyle.total}>Total: {totalAmount} birr</p>
                    </div>
                    <button type="button" className={purchaseStyle.submit} disabled={isSubmitting || hasItemError || hasPaymentError || hasSupplierError || hasDateError} onClick={handleSubmit}>{isSubmitting ? "Saving..." : "Save purchase"}</button>
                </div>
            </div>}

            <div className={styles.tableWrap}>
            <table className={styles.table}>
                <thead className={styles.header}>
                    <tr>
                        <th className={styles.names}>ID</th>
                        <th className={styles.names}>Supplier</th>
                        <th className={styles.names}>Date</th>
                        <th className={styles.names}>Amount</th>
                        <th className={styles.names}>Payment</th>
                    </tr>
                </thead>
                <tbody className={styles.body}>
                    {visiblePurchases.map(item=>(
                        <tr key={item.purchaseId} className={styles.row}>
                            <td className={styles.att}>
                                <button type="button" className={styles.rowButton} onClick={() => openDetails(item.purchaseId)}>
                                    {item.purchaseId}
                                </button>
                            </td>
                            <td className={styles.att}>{item.supplierName || "—"}</td>
                            <td className={styles.att}>{formatDisplayDate(item.purchaseDate)}{detailsLoadingId === item.purchaseId ? " (loading...)" : ""}</td>
                            <td className={styles.att}>{item.purchaseTotalAmount}</td>
                            <td className={styles.att}>{item.purchasePaymentType}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            </div>
            {!loading && loaded && purchase.length === 0 && <p className={styles.emptyState}>No purchases found.</p>}
            {!loading && loaded && purchase.length > 0 && visiblePurchases.length === 0 && <p className={styles.emptyState}>No purchases match your search.</p>}
            {!loaded && !loading && <p className={styles.emptyState}>Click Refresh to load purchases.</p>}

            {selectedPurchase && (
                <div className={styles.overlay} {...detailsOverlayHandlers}>
                    <div ref={detailsDialogRef} className={styles.model} role="dialog" aria-modal="true" aria-label="Purchase details">
                        <button onClick={closeDetails} className={styles.closeBtn} type="button" aria-label="Close"><FaTimes/></button>
                        <h3>Purchase details</h3>
                        <div className={styles.modelForm}>
                            <label>Purchase date</label>
                            <input value={formatDisplayDate(detailPurchase?.purchaseDate)} disabled/>
                            <label>Payment method</label>
                            <input value={selectedPurchase.payment?.[0]?.purchasePaymentType || ""} disabled/>
                            <label>Purchase total</label>
                            <input value={detailPurchase?.purchaseTotalAmount ?? ""} disabled/>
                            <label>Payment date(s)</label>
                            <input value={detailPaymentDates.map(formatDisplayDate).join(", ") || "—"} disabled/>
                            <label>Quantity</label>
                            <input value={(selectedPurchase.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0)} disabled/>
                            <label>Supplier name</label>
                            <input value={supplier.find(s => String(s.supplierId) === String(detailPurchase?.supplierId))?.supplierName || "Unknown"} disabled/>
                            <label>Purchase time</label>
                            <input value={detailPurchase?.purchaseTime || ""} disabled/>
                            <h4 className={purchaseStyle.sectionTitle}>Products</h4>
                            <div className={purchaseStyle.productList}>
                                {(selectedPurchase.items || []).map((item, index) => {
                                    const prod = product.find(p => String(p.productId) === String(item.ProductId));
                                    const unit = item.productUnit || prod?.productUnit;
                                    return (
                                        <div key={`${item.ProductId}-${index}`} className={purchaseStyle.productCard}>
                                            <p className={purchaseStyle.productName}>{prod?.productName || `Product #${item.ProductId}`}</p>
                                            <div className={purchaseStyle.productDetails}>
                                                <span>Qty: {formatQuantityWithUnit(item.quantity, unit)}</span>
                                                <span>Price: {item.purchasePrice} birr</span>
                                                <span>Subtotal: {Number(item.quantity || 0) * Number(item.purchasePrice || 0)} birr</span>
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

export default Purchase
