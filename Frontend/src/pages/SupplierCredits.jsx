import { useState,useEffect } from "react";
import styles from "./product.module.css"
import { FaTimes } from "react-icons/fa";
import { API_URL } from "../../client";
import toast from "react-hot-toast";



function SupplierCredit(){
    const [credit, setCredit] = useState([])
    const [supplier, setSupplier] = useState([]);
    const [searchTerm, setSearchTerm] = useState("");
    const [filteredBy, setFilteredBy] = useState("date")
    const [payment,setPayment]= useState({
        purchaseCreditPaymentAmount:"",
    });
    const [selectedCredit, setSelectedCredit]= useState(null)
    const [creditHistory, setCreditHistory]= useState(null)
    const [creditPayments, setCreditPayments] = useState([]);
    const [isPaying, setIsPaying] = useState(false);

    const fetchSupplierCredit = async () => {
        try {
            const response = await fetch(`${API_URL}/api/purchase-credit`);
            const data = await response.json();
            setCredit(Array.isArray(data) ? data : []);
        } catch {
            toast.error("Failed to load supplier credits");
        }
    };

    useEffect(() => {
        fetchSupplierCredit();

        fetch(`${API_URL}/api/supplier`)
        .then(response=>response.json())
        .then(data=>setSupplier(Array.isArray(data) ? data : []))
        .catch(() => toast.error("Failed to load suppliers"));
        }, []);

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

    const submitPayment = async () => {
        if (!selectedCredit || isPaying || paymentInvalid) return;
        setIsPaying(true);
        try {
            const requestId = (globalThis.crypto?.randomUUID?.() || `pay-${Date.now()}-${Math.random().toString(16).slice(2)}`);
            const res = await fetch(`${API_URL}/api/purchase-credit/${selectedCredit.purchaseCreditId}/payment`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    purchaseCreditPaymentAmount: paymentAmount,
                    requestId,
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.message || 'Failed to add data');
            }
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
                <h1 className={styles.title}>Supplier Credits</h1>
            </div>

            <div className={styles.adjust}>
                <input type="text" placeholder="Search..." className={styles.search} onChange={(e)=>setSearchTerm(e.target.value)}/>
                <select className={styles.filter} onChange={(e)=>setFilteredBy(e.target.value)}>
                    <option value="date">Date</option>
                    <option value="name">Name</option>
                </select>
            </div>    
            <table className={styles.table}>
                <thead className={styles.header}>
                    <tr>
                        <th className={styles.names}>Supplier Name</th>
                        <th className={styles.names}>Purchase Credit Amount</th>
                        <th className={styles.names}>Credit Date</th>
                        <th className={styles.names}>purchaseId</th>
                        <th className={styles.names}>Action</th>
                    </tr>
                </thead>
                <tbody className={styles.body}>
                    {sortedCredit.map(item => {
                        const supplierName = supplier.find(c => c.supplierId === item.supplierId)?.supplierName || "Unknown";
                        return (
                            <tr key={item.purchaseCreditId} onClick={() => {
                                setCreditHistory(item);
                                fetch(`${API_URL}/api/purchase-credit/${item.purchaseCreditId}/payment`)
                                    .then(res => res.json())
                                    .then(data => setCreditPayments(Array.isArray(data) ? data : []))
                                    .catch(() => setCreditPayments([]));
                            }}>
                                <td className={styles.att}>{supplierName}</td>
                                <td className={styles.att} >{item.purchaseCreditAmount}</td>
                                <td className={styles.att}>{item.purchaseDate}</td>
                                <td className={styles.att}>{item.purchaseId}</td>
                                <td className={styles.att}>
                                <button onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedCredit(item);
                                    setPayment({ purchaseCreditPaymentAmount: "" });
                                    fetch(`${API_URL}/api/purchase-credit/${item.purchaseCreditId}/payment`)
                                        .then(res => res.json())
                                        .then(data => setCreditPayments(Array.isArray(data) ? data : []))
                                        .catch(() => setCreditPayments([]));
                                }} className={styles.submit} disabled={parseFloat(item.purchaseCreditAmount) === 0}>Pay</button></td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            {selectedCredit && (
                    <div className={styles.overlay}>
                        <div className={styles.model}>
                            <button type="button" onClick={closePaymentModal} className={styles.closeBtn} disabled={isPaying}>
                                <FaTimes/>
                            </button>
                            <p>Total Amount to be payed:{selectedCredit.purchaseCreditAmount}</p>
                            <p>Last Paid Amount: {creditPayments.length > 0 ? creditPayments[creditPayments.length - 1].purchaseCreditPaymentAmount : "No payments yet"}</p>
                            <p>Payment left: {selectedCredit.purchaseCreditAmount}</p>
                            <label htmlFor="pay">Amount to pay: </label>
                            <input id="pay" type="number" min="0" step="0.01" value={payment.purchaseCreditPaymentAmount} disabled={isPaying} onChange={(e) => setPayment({...payment,purchaseCreditPaymentAmount: e.target.value})}/>
                            <button disabled={paymentInvalid || isPaying} type="button" className={styles.submit} onClick={submitPayment}>{isPaying ? "Saving..." : "Pay"}</button>
                            {paymentError && <p style={{ color: "#E53935", fontSize: "12px" }}>Warning: The amount paid is greater than the amount left in the credit.</p>}
                        </div>
                    </div>
                )}
                {creditHistory && (
                        <div className={styles.overlay}>
                            <div className={styles.model}>
                                <button type="button" onClick={() => setCreditHistory(null)} className={styles.closeBtn}><FaTimes/></button>
                                <h3>Payment History</h3>
                                {creditPayments.length > 0 ? creditPayments.map((p, index) => (
                                    <div key={p.purchaseCreditPaymentId || index}>
                                        <p>Date: {p.paymentDate} | Amount: {p.purchaseCreditPaymentAmount}</p>
                                    </div>
                                )) : <p>No payments made yet</p>}
                            </div>
                        </div>
                    )}
        </div>
    )
}
export default SupplierCredit;
