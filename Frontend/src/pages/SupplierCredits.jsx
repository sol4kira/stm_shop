import { useState } from "react";
import styles from "./product.module.css";
import { FaTimes } from "react-icons/fa";
import { API_URL, apiFetch } from "../../client";
import toast from "react-hot-toast";

function SupplierCredit(){
    const [credit, setCredit] = useState([]);
    const [supplier, setSupplier] = useState([]);
    const [searchTerm, setSearchTerm] = useState("");
    const [filteredBy, setFilteredBy] = useState("date");
    const [payment,setPayment]= useState({ purchaseCreditPaymentAmount:"" });
    const [selectedCredit, setSelectedCredit]= useState(null);
    const [creditHistory, setCreditHistory]= useState(null);
    const [creditPayments, setCreditPayments] = useState([]);
    const [isPaying, setIsPaying] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [historyLoadingId, setHistoryLoadingId] = useState(null);

    const fetchSupplierCredit = async () => {
        try {
            const response = await apiFetch(`${API_URL}/api/purchase-credit`);
            const data = await response.json();
            setCredit(Array.isArray(data) ? data : []);
        } catch {
            toast.error("Failed to load supplier credits");
        }
    };
    const fetchSuppliers = async () => {
        try {
            const response = await apiFetch(`${API_URL}/api/supplier`);
            const data = await response.json();
            setSupplier(Array.isArray(data) ? data : []);
        } catch {
            toast.error("Failed to load suppliers");
        }
    };
    const refreshAll = async () => {
        setLoading(true);
        try {
            await Promise.all([fetchSupplierCredit(), fetchSuppliers()]);
            setLoaded(true);
        } finally {
            setLoading(false);
        }
    };

    const sortedCredit = [...credit]
        .filter((item) => {
            if (!searchTerm.trim()) return true;
            const supplierName = supplier.find(c => c.supplierId === item.supplierId)?.supplierName || "";
            const q = searchTerm.toLowerCase();
            return supplierName.toLowerCase().includes(q) || String(item.purchaseId ?? "").includes(q);
        })
        .sort((a, b) => {
            if (filteredBy === "name") {
                const aName = supplier.find(c => c.supplierId === a.supplierId)?.supplierName || "";
                const bName = supplier.find(c => c.supplierId === b.supplierId)?.supplierName || "";
                return aName.localeCompare(bName);
            }
            return String(b.purchaseDate || "").localeCompare(String(a.purchaseDate || ""));
        });
    const paymentAmount = Number.parseFloat(payment.purchaseCreditPaymentAmount);
    const selectedRemaining = selectedCredit ? Number.parseFloat(selectedCredit.purchaseCreditAmount) : 0;
    const paymentError = !!selectedCredit && Number.isFinite(paymentAmount) && paymentAmount > selectedRemaining;
    const paymentInvalid = !selectedCredit || !Number.isFinite(paymentAmount) || paymentAmount <= 0 || paymentError;

    const closePaymentModal = () => {
        if (isPaying) return;
        setSelectedCredit(null);
        setPayment({ purchaseCreditPaymentAmount: "" });
    };

    const loadPayments = async (creditId) => {
        setHistoryLoadingId(creditId);
        try {
            const res = await apiFetch(`${API_URL}/api/purchase-credit/${creditId}/payment`);
            const data = await res.json().catch(() => []);
            const rows = Array.isArray(data) ? data : [];
            setCreditPayments(rows);
            return rows;
        } catch {
            setCreditPayments([]);
            toast.error("Failed to load payment history");
            return [];
        } finally {
            setHistoryLoadingId(null);
        }
    };

    const submitPayment = async () => {
        if (!selectedCredit || isPaying || paymentInvalid) return;
        setIsPaying(true);
        try {
            const requestId = (globalThis.crypto?.randomUUID?.() || `pay-${Date.now()}-${Math.random().toString(16).slice(2)}`);
            const res = await apiFetch(`${API_URL}/api/purchase-credit/${selectedCredit.purchaseCreditId}/payment`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ purchaseCreditPaymentAmount: paymentAmount, requestId })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.message || 'Failed to add data');
            setSelectedCredit(null);
            setPayment({ purchaseCreditPaymentAmount: "" });
            await fetchSupplierCredit();
            toast.success(data.idempotent ? 'Payment already recorded' : 'Payment added successfully');
        } catch (err) {
            toast.error(err.message || "Payment failed");
        } finally {
            setIsPaying(false);
        }
    };
    return(
        <div>
            <div className={styles.top}>
                <div>
                    <h1 className={styles.title}>Supplier credits</h1>
                </div>
                <div className={styles.topActions}>
                    <button type="button" className={styles.secondaryButton} onClick={refreshAll} disabled={loading}>{loading ? "Loading..." : "Refresh"}</button>
                </div>
            </div>

            <div className={styles.adjust}>
                <input type="text" placeholder="Search..." className={styles.search} onChange={(e)=>setSearchTerm(e.target.value)}/>
                <select className={styles.filter} value={filteredBy} onChange={(e)=>setFilteredBy(e.target.value)}>
                    <option value="date">Sort by date</option>
                    <option value="name">Name</option>
                </select>
            </div>

            <table className={styles.table}>
                <thead className={styles.header}>
                    <tr>
                        <th className={styles.names}>Supplier name</th>
                        <th className={styles.names}>Credit amount</th>
                        <th className={styles.names}>Date</th>
                        <th className={styles.names}>Purchase ID</th>
                        <th className={styles.names}>Action</th>
                    </tr>
                </thead>
                <tbody className={styles.body}>
                    {sortedCredit.map(item => {
                        const supplierName = supplier.find(c => c.supplierId === item.supplierId)?.supplierName || "Unknown";
                        return (
                            <tr key={item.purchaseCreditId} onClick={async () => { setCreditHistory(item); await loadPayments(item.purchaseCreditId); }} style={{ cursor: "pointer" }}>
                                <td className={styles.att}>{supplierName}</td>
                                <td className={styles.att}>{item.purchaseCreditAmount}</td>
                                <td className={styles.att}>{item.purchaseDate}{historyLoadingId === item.purchaseCreditId ? " (loading...)" : ""}</td>
                                <td className={styles.att}>{item.purchaseId}</td>
                                <td className={styles.att}>
                                    <button onClick={async (e) => {
                                        e.stopPropagation();
                                        setSelectedCredit(item);
                                        setPayment({ purchaseCreditPaymentAmount: "" });
                                        await loadPayments(item.purchaseCreditId);
                                    }} className={styles.submit} disabled={parseFloat(item.purchaseCreditAmount) === 0}>Pay</button>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            {!loading && loaded && credit.length === 0 && <p className={styles.emptyState}>No supplier credits found.</p>}
            {!loaded && !loading && <p className={styles.emptyState}>Click Refresh to load supplier credits.</p>}

            {selectedCredit && (
                <div className={styles.overlay}>
                    <div className={styles.model}>
                        <button type="button" onClick={closePaymentModal} className={styles.closeBtn} disabled={isPaying}><FaTimes/></button>
                        <h3>Record payment</h3>
                        <p>Remaining amount: {selectedCredit.purchaseCreditAmount}</p>
                        <p>Last payment: {creditPayments.length > 0 ? creditPayments[creditPayments.length - 1].purchaseCreditPaymentAmount : "No payments yet"}</p>
                        <label htmlFor="pay">Amount to pay</label>
                        <input id="pay" type="number" min="0" step="0.01" value={payment.purchaseCreditPaymentAmount} disabled={isPaying} onChange={(e) => setPayment({...payment,purchaseCreditPaymentAmount: e.target.value})}/>
                        <button disabled={paymentInvalid || isPaying} type="button" className={styles.submit} onClick={submitPayment}>{isPaying ? "Saving..." : "Save payment"}</button>
                        {paymentError && <p style={{ color: "#b42318", fontSize: "12px" }}>Amount cannot be greater than remaining credit.</p>}
                    </div>
                </div>
            )}

            {creditHistory && (
                <div className={styles.overlay}>
                    <div className={styles.model}>
                        <button type="button" onClick={() => setCreditHistory(null)} className={styles.closeBtn}><FaTimes/></button>
                        <h3>Payment history</h3>
                        {creditPayments.length > 0 ? creditPayments.map((p, index) => (
                            <div key={p.purchaseCreditPaymentId || index}>
                                <p>{p.paymentDate} — {p.purchaseCreditPaymentAmount}</p>
                            </div>
                        )) : <p>No payments made yet.</p>}
                    </div>
                </div>
            )}
        </div>
    )
}
export default SupplierCredit;
