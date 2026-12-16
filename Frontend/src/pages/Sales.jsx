import { useState } from "react";
import styles from "./product.module.css";
import saleStyle from "./sales.module.css";
import { FaTimes } from "react-icons/fa";
import { API_URL, apiFetch } from "../../client";
import { matchesSearch } from "../utils/search";
import { centsToNumber, toCents } from "../utils/money";
import { createRequestId } from "../utils/requestId";
import toast from "react-hot-toast";

function Sales(){
    const [modal, showModal] = useState(false);
    const [customers, setCustomer] = useState([]);
    const [customerId, setCustomerId] = useState("");
    const [allProducts, setAllProducts] = useState([]);
    const [productInput, setProductInput] = useState([{ productId: "", productName: "", quantity: "", salePrice: "" }]);
    const [selectedProductId, setSelectedProductId] = useState("");
    const [sales, setSales]= useState([]);
    const [payment,setPayment]= useState({ salePaymentAmount:"", salePaymentType: "cash" });
    const [credit,setCredit] = useState({ saleCreditDueDate:"" });
    const [selectedSales, setSelectedSales] = useState(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [detailsLoadingId, setDetailsLoadingId] = useState(null);
    const [searchTerm, setSearchTerm] = useState("");
    const [filterBy, setFilterBy] = useState("date");
    const [paymentFilter, setPaymentFilter] = useState("");

    const fetchCustomers = async () => {
        try {
            const response = await apiFetch(`${API_URL}/api/customer`);
            const data = await response.json();
            setCustomer(Array.isArray(data) ? data : []);
        } catch {
            toast.error("Failed to load customers");
        }
    };
    const fetchProducts = async () => {
        try {
            const response = await apiFetch(`${API_URL}/api/products`);
            const data = await response.json();
            setAllProducts(Array.isArray(data) ? data : []);
        } catch {
            toast.error("Failed to load products");
        }
    };
    const fetchSales = async () => {
        setLoading(true);
        try {
            const response = await apiFetch(`${API_URL}/api/sales`);
            const data = await response.json();
            setSales(Array.isArray(data) ? data : []);
            setLoaded(true);
        } catch {
            toast.error("Failed to load sales");
        } finally {
            setLoading(false);
        }
    };
    const refreshAll = async () => {
        await Promise.all([fetchSales(), fetchCustomers(), fetchProducts()]);
    };
    const openAddModal = async () => {
        showModal(true);
        await Promise.all([fetchCustomers(), fetchProducts()]);
    };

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
            item.customerName,
            item.saleTotalAmount,
            item.salePaymentType,
        ]);
        const matchesPayment = paymentFilter === "" || item.salePaymentType === paymentFilter;
        return matchesText && matchesPayment;
    });

    const addProduct = () => {
        const selected = allProducts.find(p => p.productId === parseInt(selectedProductId));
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
        const updated = [...productInput];
        updated[index][field] = value;
        setProductInput(updated);
    };
    const closeModal = () => {
        if (isSubmitting) return;
        showModal(false);
    };
    const resetForm = () => {
        setProductInput([{ productId: "", productName: "", quantity: "", salePrice: "" }]);
        setPayment({ salePaymentType: "cash", salePaymentAmount: "" });
        setCredit({ saleCreditDueDate: "" });
        setSelectedProductId("");
        setCustomerId("");
    };

    // Totals are summed in cents so 0.10 + 0.20 is exactly 0.30.
    const totalCents = productInput.reduce((sum, item) => {
        const priceCents = toCents(item.salePrice);
        const quantity = Number(item.quantity || 0);
        if (priceCents === null || !Number.isInteger(quantity) || quantity <= 0) return sum;
        return sum + priceCents * quantity;
    }, 0);
    const totalSaleAmount = centsToNumber(totalCents);
    const paidInput = String(payment.salePaymentAmount ?? "").trim();
    const paidCents = paidInput === "" ? 0 : toCents(paidInput);
    const creditCents = paidCents === null ? 0 : Math.max(totalCents - paidCents, 0);

    // Walk-in is customerId 0. It is a real row, not a fallback, so credit
    // sales only accept a registered customer (id 1 and up).
    const numericCustomerId = Number(customerId || 0);
    const hasCustomerError = payment.salePaymentType === "credit" && numericCustomerId <= 0;
    const hasPaymentError =
        paidCents === null ||
        paidCents > totalCents ||
        (payment.salePaymentType !== "credit" && paidCents !== totalCents);
    const hasStockError = productInput.some(item => {
        const product = allProducts.find(p => String(p.productId) === String(item.productId));
        return product && parseInt(item.quantity || 0) > Number(product.productQuantity || 0);
    });

    const submitSale = async () => {
        if (isSubmitting || hasStockError || hasPaymentError || hasCustomerError) return;
        const items = productInput.filter(i => i.productId && i.quantity && i.salePrice !== "");
        if (items.length === 0) {
            toast.error("Add at least one valid item");
            return;
        }
        setIsSubmitting(true);
        try {
            const requestId = createRequestId("sale");
            const res = await apiFetch(`${API_URL}/api/sales`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    customerId: numericCustomerId,
                    items: items.map((i) => ({ productId: i.productId, quantity: Number(i.quantity), salePrice: i.salePrice })),
                    payment: { salePaymentType: payment.salePaymentType, salePaymentAmount: centsToNumber(paidCents) },
                    credit: { saleCreditDueDate: credit.saleCreditDueDate },
                    requestId,
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.message || 'Failed to create sale');
            showModal(false);
            resetForm();
            await fetchSales();
            toast.success(data.idempotent ? 'Sale already recorded' : 'Sale created successfully');
        } catch (err) {
            toast.error(err.message || "Failed to create sale");
        } finally {
            setIsSubmitting(false);
        }
    };

    const openDetails = async (saleId) => {
        setDetailsLoadingId(saleId);
        try {
            const res = await apiFetch(`${API_URL}/api/sales/${saleId}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || "Failed to load sale details");
            setSelectedSales(data);
        } catch (err) {
            toast.error(err.message || "Failed to load sale details");
        } finally {
            setDetailsLoadingId(null);
        }
    };

    return(
        <div>
            <div className={styles.top}>
                <div>
                    <h1 className={styles.title}>Sales</h1>
                </div>
                <div className={styles.topActions}>
                    <button type="button" className={styles.secondaryButton} onClick={refreshAll} disabled={loading}>{loading ? "Loading..." : "Refresh"}</button>
                    <button type="button" className={styles.addButton} onClick={openAddModal}>Add sale</button>
                </div>
            </div>

            <div className={styles.adjust}>
                <input type="text" placeholder="Search customer, date, amount..." className={styles.search} value={searchTerm} onChange={(e)=>setSearchTerm(e.target.value)}/>
                <select className={styles.filter} value={filterBy} onChange={(e) => setFilterBy(e.target.value)}>
                    <option value="date">Sort by date</option>
                    <option value="name">Name</option>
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

            {modal && <div className={styles.overlay}>
                <div className={styles.model}>
                    <div className={styles.modelHeder}>
                        <h4>Add sale</h4>
                        <button onClick={closeModal} type="button" disabled={isSubmitting}><FaTimes/></button>
                    </div>
                    <div className={styles.modelForm}>
                        <label className={styles.productName} htmlFor="name">Customer Name</label>
                        <select className={styles.proName} name="name" id="name" value={customerId} onChange={(e)=>setCustomerId(e.target.value)}>
                            <option value="">Walk-in / Select customer</option>
                            {customers.map(c=> <option key={c.customerId} value={c.customerId}>{c.customerName}</option>)}
                        </select>

                        <label>Product</label>
                        <div className={saleStyle.adjust}>
                            <select value={selectedProductId} onChange={(e) => setSelectedProductId(e.target.value)}>
                                <option value="">Select product</option>
                                {allProducts.filter(p => Number(p.productQuantity) > 0 || Number(p.isActive) === 1).map(p => (
                                    <option key={p.productId} value={p.productId}>{p.productName}</option>
                                ))}
                            </select>
                            <button type="button" className={saleStyle.addBtn} onClick={addProduct}>Add item</button>
                        </div>

                        {productInput.map((item, index) => item.productId ? (
                            <div key={item.productId} className={saleStyle.productRow}>
                                <span>{item.productName}</span>
                                <input type="number" placeholder="Qty" value={item.quantity} onChange={(e) => handleItemChange(index, "quantity", e.target.value)} />
                                <input type="number" placeholder="Price" value={item.salePrice} onChange={(e) => handleItemChange(index, "salePrice", e.target.value)} />
                                <button type="button" className={saleStyle.removeBtn} onClick={() => removeProduct(item.productId)}>Remove</button>
                                {(() => {
                                    const product = allProducts.find(p => String(p.productId) === String(item.productId));
                                    if (product && parseInt(item.quantity || 0) > Number(product.productQuantity || 0)) {
                                        return <p style={{ color: "#b42318", fontSize: "12px" }}>Only {product.productQuantity} in stock</p>;
                                    }
                                    return null;
                                })()}
                            </div>
                        ) : null)}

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
                                <label htmlFor="DueDate">Due date</label>
                                <input type="date" id="DueDate" value={credit.saleCreditDueDate} onChange={(e)=>setCredit({...credit,saleCreditDueDate:e.target.value})}/>
                            </div>
                        )}
                        {hasPaymentError && <p style={{ color: "#b42318", fontSize: "12px" }}>{payment.salePaymentType === "credit" ? `Paid amount cannot exceed the total (${totalSaleAmount})` : `Paid amount must equal total amount (${totalSaleAmount})`}</p>}
                        {hasCustomerError && <p style={{ color: "#b42318", fontSize: "12px" }}>Select a registered customer for credit sales</p>}
                        <p className={saleStyle.total}>Total: {totalSaleAmount} birr</p>
                    </div>
                    <button type="button" className={saleStyle.submit} disabled={isSubmitting || hasStockError || hasPaymentError || hasCustomerError} onClick={submitSale}>{isSubmitting ? "Saving..." : "Save sale"}</button>
                </div>
            </div>}

            <table className={styles.table}>
                <thead className={styles.header}>
                    <tr>
                        <th className={styles.names}>ID</th>
                        <th className={styles.names}>Customer</th>
                        <th className={styles.names}>Date</th>
                        <th className={styles.names}>Amount</th>
                        <th className={styles.names}>Payment</th>
                    </tr>
                </thead>
                <tbody className={styles.body}>
                    {visibleSales.map(item =>(
                        <tr key={item.saleId} onClick={() => openDetails(item.saleId)} style={{ cursor: "pointer" }}>
                            <td className={styles.att}>{item.saleId}</td>
                            <td className={styles.att}>{item.customerName || "Walk-in"}</td>
                            <td className={styles.att}>{item.saleDate}{detailsLoadingId === item.saleId ? " (loading...)" : ""}</td>
                            <td className={styles.att}>{item.saleTotalAmount}</td>
                            <td className={styles.att}>{item.salePaymentType}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {!loading && loaded && sales.length === 0 && <p className={styles.emptyState}>No sales found.</p>}
            {!loading && loaded && sales.length > 0 && visibleSales.length === 0 && <p className={styles.emptyState}>No sales match your search.</p>}
            {!loaded && !loading && <p className={styles.emptyState}>Click Refresh to load sales.</p>}

            {selectedSales && (
            <div className={styles.overlay}>
                <div className={styles.model}>
                    <button onClick={() => setSelectedSales(null)} className={styles.closeBtn} type="button"><FaTimes/></button>
                    <h3>Sale details</h3>
                    <div className={styles.modelForm}>
                        <label>Sale date</label>
                        <input value={selectedSales.sales?.[0]?.saleDate || ""} disabled/>
                        <label>Payment method</label>
                        <input value={selectedSales.payment?.[0]?.salePaymentType || ""} disabled/>
                        <label>Amount paid</label>
                        <input value={selectedSales.sales?.[0]?.saleTotalAmount ?? ""} disabled/>
                        <label>Quantity</label>
                        <input value={(selectedSales.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0)} disabled/>
                        <label>Customer name</label>
                        <input value={customers.find(c => String(c.customerId) === String(selectedSales.sales?.[0]?.customerId))?.customerName || "Walk-in"} disabled/>
                        <label>Sale time</label>
                        <input value={selectedSales.sales?.[0]?.saleTime || ""} disabled/>
                        <h4 className={saleStyle.sectionTitle}>Products</h4>
                        <div className={saleStyle.productList}>
                            {(selectedSales.items || []).map((item, index) => {
                                const product = allProducts.find(p => String(p.productId) === String(item.ProductId));
                                return (
                                    <div key={index} className={saleStyle.productCard}>
                                        <p className={saleStyle.productName}>{product?.productName || `Product #${item.ProductId}`}</p>
                                        <div className={saleStyle.productDetails}>
                                            <span>Qty: {item.quantity}</span>
                                            <span>Price: {item.salePrice} birr</span>
                                            <span>Subtotal: {Number(item.quantity || 0) * Number(item.salePrice || 0)} birr</span>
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
