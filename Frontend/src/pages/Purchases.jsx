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
import toast from "react-hot-toast";

function Purchase(){
    const [purchase,setPurchase] = useState([]);
    const [items, setItems] = useState([{ productId: "", quantity: "", purchasePrice: "" }]);
    const [searchTerm, setSearchTerm] = useState("");
    const [paymentFilter, setPaymentFilter] = useState("");
    const [selectedPurchase, setSelectedPurchase] = useState(null);
    const [filteredBy,setFilteredBy] = useState("date");
    const [showAddModel, setShowAddModel] = useState(false);
    const [supplierId, setSupplierId] = useState("");
    const [product, setProduct] = useState([]);
    const [payment, setPayment] = useState({ purchasePaymentType: "cash", purchasePaymentAmount: "" });
    const [newProduct, setNewProduct] = useState({ productName: "", color: "", productType: "", productDescription: "", productPurchasingPrice: 0, productSellingPrice: 0, productQuantity: 0 });
    const [supplier, setSupplier] = useState([]);
    const [credit, setCredit] = useState({ purchaseCreditAmount: "", purchaseCreditDueDate: "" });
    const [showNewProduct, setShowNewProduct] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [detailsLoadingId, setDetailsLoadingId] = useState(null);
    const [readError, setReadError] = useState("");
    const readAbortRef = useRef(null);
    const detailAbortRef = useRef(null);
    const purchaseMutation = useMutation();
    const productMutation = useMutation();
    const isSubmitting = purchaseMutation.pending;
    const isSavingProduct = productMutation.pending;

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
        resetForm();
        setShowAddModel(true);
        await Promise.all([fetchProducts(), fetchSuppliers()]);
    };

    const handleItemChange = (index, field, value) => {
        setItems((prev) =>
            prev.map((item, i) => {
                if (i !== index) return item;
                if (field === "productId") {
                    const selected = product.find(p => String(p.productId) === String(value));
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
        if (isSubmitting || isSavingProduct) return;
        setShowAddModel(false);
        purchaseMutation.reset();
    };
    const { dialogRef: purchaseDialogRef, overlayHandlers: purchaseOverlayHandlers } = useDialog(
        showAddModel,
        closeModal,
        isSubmitting || isSavingProduct
    );
    const resetForm = () => {
        setItems([{ productId: "", quantity: "", purchasePrice: "" }]);
        setSupplierId("");
        setPayment({ purchasePaymentType: "cash", purchasePaymentAmount: "" });
        setCredit({ purchaseCreditAmount: "", purchaseCreditDueDate: "" });
        setShowNewProduct(false);
    };

    const productRows = items.filter(item => item.productId);
    const validItems = productRows.filter(item => {
        const quantity = Number(item.quantity);
        return Number.isInteger(quantity) && quantity > 0 && toCents(item.purchasePrice) !== null;
    });
    const hasItemError = productRows.some(item => {
        const quantity = Number(item.quantity);
        return !(Number.isInteger(quantity) && quantity > 0 && toCents(item.purchasePrice) !== null);
    });

    const handleSubmit = async () => {
        if (isSubmitting || hasItemError || hasPaymentError || hasCreditError || hasSupplierError) return;
        if (validItems.length === 0) { toast.error("Add at least one valid item"); return; }
        const result = await purchaseMutation.run(`${API_URL}/api/purchase`, {
            method: "POST",
            body: {
                supplierId: Number(supplierId || 0),
                items: validItems.map((i) => ({ productId: i.productId, quantity: Number(i.quantity), purchasePrice: i.purchasePrice })),
                payment: { purchasePaymentType: payment.purchasePaymentType, purchasePaymentAmount: centsToNumber(paidCents) },
                credit: { purchaseCreditDueDate: credit.purchaseCreditDueDate },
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

    // Totals are summed in cents so 10.10 * 3 is exactly 30.30.
    const totalCents = items.reduce((sum, item) => {
        const priceCents = toCents(item.purchasePrice);
        const quantity = Number(item.quantity || 0);
        if (priceCents === null || !Number.isInteger(quantity) || quantity <= 0) return sum;
        return sum + priceCents * quantity;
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
    const hasCreditError = payment.purchasePaymentType === "credit" && !credit.purchaseCreditDueDate;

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
        const result = await productMutation.run(`${API_URL}/api/products`, {
            method: "POST",
            body: newProduct,
            requestPrefix: "product-inline",
        });
        if (!result.ok) {
            if (!result.aborted && !result.skipped) toast.error(result.error);
            return;
        }
        const createdId = result.data?.product_id ?? result.data?.productId;
        setProduct((prev) => [...prev, { ...newProduct, productId: createdId }]);
        setNewProduct({ productName: "", color: "", productType: "", productDescription: "", productPurchasingPrice: 0, productSellingPrice: 0, productQuantity: 0 });
        setShowNewProduct(false);
        productMutation.reset();
        toast.success("Product added");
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
            item.supplierName,
            item.purchaseTotalAmount,
            item.purchasePaymentType,
        ]);
        const matchesPayment = paymentFilter === "" || item.purchasePaymentType === paymentFilter;
        return matchesText && matchesPayment;
    });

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
                <div ref={purchaseDialogRef} className={styles.model} role="dialog" aria-modal="true" aria-label="Add purchase" aria-busy={isSubmitting || isSavingProduct}>
                    <div className={styles.modelHeder}>
                        <h4>Add purchase</h4>
                        <button onClick={closeModal} type="button" disabled={isSubmitting || isSavingProduct} aria-label="Close"><FaTimes/></button>
                    </div>
                    <div className={styles.modelForm}>
                        <label className={styles.productName} htmlFor="name">Supplier Name</label>
                        <select name="name" id="name" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                            <option value="">Select supplier</option>
                            {supplier.map(s=> (<option key={s.supplierId} value={s.supplierId}>{s.supplierName}</option>))}
                        </select>

                        <label>Products</label>
                        <select value="" onChange={(e) => {
                            if (!e.target.value) return;
                            const existing = items.find(i => String(i.productId) === String(e.target.value));
                            if (existing) return;
                            const selected = product.find(p => String(p.productId) === String(e.target.value));
                            setItems([...items.filter(i=>i.productId), { productId: e.target.value, quantity: "", purchasePrice: selected ? Number(selected.productPurchasingPrice ?? 0) : "" }]);
                        }}>
                            <option value="">Select product</option>
                            {product.map(p => (<option key={p.productId} value={p.productId}>{p.productName}</option>))}
                        </select>

                        {items.map((item, index) => item.productId ? (
                            <div key={`${item.productId}-${index}`} className={purchaseStyle.productRow}>
                                <span>{product.find(p => String(p.productId) === String(item.productId))?.productName}</span>
                                <input type="number" placeholder="Qty" aria-label="Quantity" value={item.quantity} onChange={(e) => handleItemChange(index, "quantity", e.target.value)} />
                                <input type="number" placeholder="Price" aria-label="Purchase price" value={item.purchasePrice} onChange={(e) => handleItemChange(index, "purchasePrice", e.target.value)} />
                                <button onClick={() => { const next = items.filter((_, i) => i !== index); setItems(next.length ? next : [{ productId: "", quantity: "", purchasePrice: "" }]); }} type="button" className={purchaseStyle.removeBtn} aria-label="Remove product"><FaTrash size={14} aria-hidden="true"/></button>
                            </div>
                        ) : null)}
                        <div>
                            <button type="button" className={styles.secondaryButton} onClick={() => setShowNewProduct(!showNewProduct)} style={{ marginTop: 10 }}>New product</button>
                            {showNewProduct && (
                                <div className={styles.newProductSection}>
                                    <input placeholder="Product Name" value={newProduct.productName} onChange={(e) => setNewProduct({...newProduct, productName: e.target.value})} />
                                    <input placeholder="Product Type" value={newProduct.productType} onChange={(e) => setNewProduct({...newProduct, productType: e.target.value})} />
                                    <input placeholder="Description" value={newProduct.productDescription} onChange={(e) => setNewProduct({...newProduct, productDescription: e.target.value})} />
                                    <input type="number" placeholder="Purchase Price" value={newProduct.productPurchasingPrice} onChange={(e) => setNewProduct({...newProduct, productPurchasingPrice: e.target.value})} />
                                    <input type="number" placeholder="Selling Price" value={newProduct.productSellingPrice} onChange={(e) => setNewProduct({...newProduct, productSellingPrice: e.target.value})} />
                                    <input type="number" placeholder="Quantity" value={newProduct.productQuantity} onChange={(e) => setNewProduct({...newProduct, productQuantity: e.target.value})} />
                                    <button type="button" className={styles.saveNewBtn} disabled={isSavingProduct} onClick={() => void saveNewProduct()}>{isSavingProduct ? "Saving..." : "Save product"}</button>
                                    {productMutation.error && <p className={styles.errorBanner} role="alert">{productMutation.error}</p>}
                                </div>
                            )}
                        </div>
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
                                <label htmlFor="DueDate">Due date</label>
                                <input type="date" id="DueDate" value={credit.purchaseCreditDueDate} onChange={(e) => setCredit({...credit, purchaseCreditDueDate: e.target.value})} />
                            </div>
                        )}
                        {hasItemError && <p style={{ color: "#b42318", fontSize: "12px" }}>Each item needs a whole quantity above 0 and a valid price</p>}
                        {hasPaymentError && <p style={{ color: "#b42318", fontSize: "12px" }}>{payment.purchasePaymentType === "credit" ? `Paid amount cannot exceed the total (${totalAmount})` : `Paid amount must equal total amount (${totalAmount})`}</p>}
                        {hasSupplierError && <p style={{ color: "#b42318", fontSize: "12px" }}>Select the supplier for this purchase</p>}
                        {hasCreditError && <p style={{ color: "#b42318", fontSize: "12px" }}>A credit purchase needs a due date</p>}
                        {purchaseMutation.error && <p className={styles.errorBanner} role="alert">{purchaseMutation.error}</p>}
                        <p className={purchaseStyle.total}>Total: {totalAmount} birr</p>
                    </div>
                    <button type="button" className={purchaseStyle.submit} disabled={isSubmitting || hasItemError || hasPaymentError || hasCreditError || hasSupplierError} onClick={handleSubmit}>{isSubmitting ? "Saving..." : "Save purchase"}</button>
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
                            <td className={styles.att}>{item.purchaseDate}{detailsLoadingId === item.purchaseId ? " (loading...)" : ""}</td>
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
                            <input value={selectedPurchase.purchase?.[0]?.purchaseDate || ""} disabled/>
                            <label>Payment method</label>
                            <input value={selectedPurchase.payment?.[0]?.purchasePaymentType || ""} disabled/>
                            <label>Amount paid</label>
                            <input value={selectedPurchase.purchase?.[0]?.purchaseTotalAmount ?? ""} disabled/>
                            <label>Quantity</label>
                            <input value={(selectedPurchase.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0)} disabled/>
                            <label>Supplier name</label>
                            <input value={supplier.find(s => String(s.supplierId) === String(selectedPurchase.purchase?.[0]?.supplierId))?.supplierName || "Unknown"} disabled/>
                            <label>Purchase time</label>
                            <input value={selectedPurchase.purchase?.[0]?.purchaseTime || ""} disabled/>
                            <h4 className={purchaseStyle.sectionTitle}>Products</h4>
                            <div className={purchaseStyle.productList}>
                                {(selectedPurchase.items || []).map((item, index) => {
                                    const prod = product.find(p => String(p.productId) === String(item.ProductId));
                                    return (
                                        <div key={`${item.ProductId}-${index}`} className={purchaseStyle.productCard}>
                                            <p className={purchaseStyle.productName}>{prod?.productName || `Product #${item.ProductId}`}</p>
                                            <div className={purchaseStyle.productDetails}>
                                                <span>Qty: {item.quantity}</span>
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
