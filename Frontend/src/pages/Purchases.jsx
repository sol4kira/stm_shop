import { useState } from "react";
import styles from "./product.module.css";
import purchaseStyle from "./sales.module.css";
import { FaTimes, FaTrash } from "react-icons/fa";
import { API_URL, apiFetch } from "../../client";
import { matchesSearch } from "../utils/search";
import { centsToNumber, toCents } from "../utils/money";
import { createRequestId } from "../utils/requestId";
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
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isSavingProduct, setIsSavingProduct] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [detailsLoadingId, setDetailsLoadingId] = useState(null);

    const fetchPurchase = async () => {
        setLoading(true);
        try {
            const response = await apiFetch(`${API_URL}/api/purchase`);
            const data = await response.json();
            setPurchase(Array.isArray(data) ? data : []);
            setLoaded(true);
        } catch {
            toast.error("Failed to load purchases");
        } finally {
            setLoading(false);
        }
    };
    const fetchProducts = async () => {
        try {
            const res = await apiFetch(`${API_URL}/api/products`);
            const data = await res.json();
            setProduct(Array.isArray(data) ? data : []);
        } catch { toast.error("Failed to load products"); }
    };
    const fetchSuppliers = async () => {
        try {
            const res = await apiFetch(`${API_URL}/api/supplier`);
            const data = await res.json();
            setSupplier(Array.isArray(data) ? data : []);
        } catch { toast.error("Failed to load suppliers"); }
    };
    const refreshAll = async () => { await Promise.all([fetchPurchase(), fetchProducts(), fetchSuppliers()]); };
    const openAddModel = async () => { setShowAddModel(true); await Promise.all([fetchProducts(), fetchSuppliers()]); };

    const handleItemChange = (index, field, value) => {
        const newItems = [...items];
        newItems[index][field] = value;
        if (field === "productId") {
            const selected = product.find(p => String(p.productId) === String(value));
            newItems[index].purchasePrice = selected ? Number(selected.productPurchasingPrice ?? 0) : "";
        }
        setItems(newItems);
    };
    const closeModal = () => { if (isSubmitting) return; setShowAddModel(false); };
    const resetForm = () => {
        setItems([{ productId: "", quantity: "", purchasePrice: "" }]);
        setSupplierId("");
        setPayment({ purchasePaymentType: "cash", purchasePaymentAmount: "" });
        setCredit({ purchaseCreditAmount: "", purchaseCreditDueDate: "" });
        setShowNewProduct(false);
    };

    const handleSubmit = async () => {
        if (isSubmitting || hasPaymentError || hasCreditError || hasSupplierError) return;
        const validItems = items.filter(i => i.productId && i.quantity && i.purchasePrice !== "");
        if (validItems.length === 0) { toast.error("Add at least one valid item"); return; }
        setIsSubmitting(true);
        try {
            const requestId = createRequestId("purchase");
            const res = await apiFetch(`${API_URL}/api/purchase`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    supplierId: Number(supplierId || 0),
                    items: validItems.map((i) => ({ productId: i.productId, quantity: Number(i.quantity), purchasePrice: i.purchasePrice })),
                    payment: { purchasePaymentType: payment.purchasePaymentType, purchasePaymentAmount: centsToNumber(paidCents) },
                    credit: { purchaseCreditDueDate: credit.purchaseCreditDueDate },
                    requestId,
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.message || "Failed to create purchase");
            setShowAddModel(false);
            resetForm();
            await fetchPurchase();
            toast.success(data.idempotent ? "Purchase already recorded" : "Purchase created successfully");
        } catch (err) {
            toast.error(err.message || "Failed to create purchase");
        } finally {
            setIsSubmitting(false);
        }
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

    const openDetails = async (purchaseId) => {
        setDetailsLoadingId(purchaseId);
        try {
            const res = await apiFetch(`${API_URL}/api/purchase/${purchaseId}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || "Failed to load purchase details");
            setSelectedPurchase(data);
        } catch (err) {
            toast.error(err.message || "Failed to load purchase details");
        } finally {
            setDetailsLoadingId(null);
        }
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
                    <button type="button" className={styles.secondaryButton} onClick={refreshAll} disabled={loading}>{loading ? "Loading..." : "Refresh"}</button>
                    <button type="button" className={styles.addButton} onClick={openAddModel}>Add purchase</button>
                </div>
            </div>

            <div className={styles.adjust}>
                <input type="text" placeholder="Search supplier, date, amount..." className={styles.search} value={searchTerm} onChange={(e)=>setSearchTerm(e.target.value)}/>
                <select className={styles.filter} value={filteredBy} onChange={(e) => setFilteredBy(e.target.value)}>
                    <option value="date">Sort by date</option>
                    <option value="name">Supplier</option>
                    <option value="amount">Amount</option>
                    <option value="id">ID</option>
                </select>
                <select className={styles.filter} value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)}>
                    <option value="">All payments</option>
                    <option value="cash">Cash</option>
                    <option value="mobile_banking">Mobile Banking</option>
                    <option value="credit">Credit</option>
                </select>
            </div>

            {showAddModel && <div className={styles.overlay}>
                <div className={styles.model}>
                    <div className={styles.modelHeder}>
                        <h4>Add purchase</h4>
                        <button onClick={closeModal} type="button" disabled={isSubmitting}><FaTimes/></button>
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
                            <div key={`${item.productId}-${index}`} style={{ display: "flex", gap: "10px", marginTop: "8px", flexWrap: "wrap", alignItems: "center" }}>
                                <span style={{ minWidth: 120 }}>{product.find(p => String(p.productId) === String(item.productId))?.productName}</span>
                                <input type="number" placeholder="Qty" value={item.quantity} onChange={(e) => handleItemChange(index, "quantity", e.target.value)} />
                                <input type="number" placeholder="Price" value={item.purchasePrice} onChange={(e) => handleItemChange(index, "purchasePrice", e.target.value)} />
                                <button onClick={() => { const next = items.filter((_, i) => i !== index); setItems(next.length ? next : [{ productId: "", quantity: "", purchasePrice: "" }]); }} type="button" className={purchaseStyle.removeBtn}><FaTrash size={14}/></button>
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
                                    <button type="button" className={styles.saveNewBtn} disabled={isSavingProduct} onClick={async () => {
                                        if (isSavingProduct) return;
                                        setIsSavingProduct(true);
                                        try {
                                            const res = await apiFetch(`${API_URL}/api/products`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(newProduct) });
                                            const data = await res.json().catch(()=>({}));
                                            if (!res.ok) throw new Error(data.message || "Failed to add product");
                                            setProduct((prev)=>[...prev, { ...newProduct, productId: data.product_id }]);
                                            setNewProduct({ productName: "", color: "", productType: "", productDescription: "", productPurchasingPrice: 0, productSellingPrice: 0, productQuantity: 0 });
                                            setShowNewProduct(false);
                                            toast.success("Product added");
                                        } catch (err) { toast.error(err.message || "Failed to add product"); }
                                        finally { setIsSavingProduct(false); }
                                    }}>{isSavingProduct ? "Saving..." : "Save product"}</button>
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
                        {hasPaymentError && <p style={{ color: "#b42318", fontSize: "12px" }}>{payment.purchasePaymentType === "credit" ? `Paid amount cannot exceed the total (${totalAmount})` : `Paid amount must equal total amount (${totalAmount})`}</p>}
                        {hasSupplierError && <p style={{ color: "#b42318", fontSize: "12px" }}>Select the supplier for this purchase</p>}
                        {hasCreditError && <p style={{ color: "#b42318", fontSize: "12px" }}>A credit purchase needs a due date</p>}
                        <p className={purchaseStyle.total}>Total: {totalAmount} birr</p>
                    </div>
                    <button type="button" className={purchaseStyle.submit} disabled={isSubmitting || hasPaymentError || hasCreditError || hasSupplierError} onClick={handleSubmit}>{isSubmitting ? "Saving..." : "Save purchase"}</button>
                </div>
            </div>}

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
                        <tr key={item.purchaseId} onClick={() => openDetails(item.purchaseId)} style={{ cursor: "pointer" }}>
                            <td className={styles.att}>{item.purchaseId}</td>
                            <td className={styles.att}>{item.supplierName || "—"}</td>
                            <td className={styles.att}>{item.purchaseDate}{detailsLoadingId === item.purchaseId ? " (loading...)" : ""}</td>
                            <td className={styles.att}>{item.purchaseTotalAmount}</td>
                            <td className={styles.att}>{item.purchasePaymentType}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {!loading && loaded && purchase.length === 0 && <p className={styles.emptyState}>No purchases found.</p>}
            {!loading && loaded && purchase.length > 0 && visiblePurchases.length === 0 && <p className={styles.emptyState}>No purchases match your search.</p>}
            {!loaded && !loading && <p className={styles.emptyState}>Click Refresh to load purchases.</p>}

            {selectedPurchase && (
                <div className={styles.overlay}>
                    <div className={styles.model}>
                        <button onClick={() => setSelectedPurchase(null)} className={styles.closeBtn} type="button"><FaTimes/></button>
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
                                        <div key={index} className={purchaseStyle.productCard}>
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
