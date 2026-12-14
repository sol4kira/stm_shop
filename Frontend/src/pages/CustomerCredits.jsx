import { useState,useEffect } from "react";
import styles from "./product.module.css"
import { FaTimes } from "react-icons/fa";
import { API_URL } from "../../client";
import toast from "react-hot-toast";

function CustomerCredit(){
    const [credit, setCredit] = useState([])
    const [customer, setCustomer] = useState([]);
    const [searchTerm, setSearchTerm] = useState("");
    const [filteredBy, setFilteredBy] = useState("date")
    const [payment,setPayment]= useState({
        saleCreditPaymentAmount:"",
    });
    const [selectedCredit, setSelectedCredit]= useState(null)
    const [creditHistory, setCreditHistory]= useState(null)
    const [creditPayments, setCreditPayments] = useState([]);
    const [isPaying, setIsPaying] = useState(false);

    const fetchCustomerCredit = async () => {
        try {
            const response = await fetch(`${API_URL}/api/sale-credit`);
            const data = await response.json();
            setCredit(Array.isArray(data) ? data : []);
        } catch {
            toast.error("Failed to load customer credits");
        }
    };

    useEffect(() => {
        fetchCustomerCredit();

        fetch(`${API_URL}/api/customer`)
        .then(response=>response.json())
        .then(data=>setCustomer(Array.isArray(data) ? data : []))
        .catch(() => toast.error("Failed to load customers"));

        }, []);

    const sortedCredit = [...credit]
        .filter((item) => {
            if (!searchTerm.trim()) return true;
            const customerName = customer.find(c => c.customerId === item.customerId)?.customerName || "";
            const q = searchTerm.toLowerCase();
            return customerName.toLowerCase().includes(q) || String(item.saleId ?? "").includes(q);
        })
        .sort((a, b) => {
        if (filteredBy === "name") {
          const aName = customer.find(c => c.customerId === a.customerId)?.customerName || "";
          const bName = customer.find(c => c.customerId === b.customerId)?.customerName || "";
          return aName.localeCompare(bName);
        }
        return String(b.saleDate || "").localeCompare(String(a.saleDate || ""));
    });

    const paymentAmount = Number.parseFloat(payment.saleCreditPaymentAmount);
    const selectedRemaining = selectedCredit ? Number.parseFloat(selectedCredit.saleCreditAmount) : 0;
    const paymentError = !!selectedCredit && Number.isFinite(paymentAmount) && paymentAmount > selectedRemaining;
    const paymentInvalid = !selectedCredit || !Number.isFinite(paymentAmount) || paymentAmount <= 0 || paymentError;

    const closePaymentModal = () => {
        if (isPaying) return;
        setSelectedCredit(null);
        setPayment({ saleCreditPaymentAmount: "" });
    };

    const submitPayment = async () => {
        if (!selectedCredit || isPaying || paymentInvalid) return;
        setIsPaying(true);
        try {
            const requestId = (globalThis.crypto?.randomUUID?.() || `pay-${Date.now()}-${Math.random().toString(16).slice(2)}`);
            const res = await fetch(`${API_URL}/api/sale-credit/${selectedCredit.saleCreditId}/payment`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    saleCreditPaymentAmount: paymentAmount,
                    requestId,
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.message || 'Failed to add data');
            }
            setSelectedCredit(null);
            setPayment({ saleCreditPaymentAmount: "" });
            await fetchCustomerCredit();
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
                <h1 className={styles.title}>Customer Credits</h1>
            </div>

            <div className={styles.adjust}>
                <input type="text" placeholder="Search..." className={styles.search} onChange={(e)=>setSearchTerm(e.target.value)}/>
                <select className={styles.filter} onChange={(e)=>setFilteredBy(e.target.value)}>
                    <option value="">--Select--</option>
                    <option value="name">Name</option>
                    <option value="date">Date</option>
                </select>
            </div>    
            <table className={styles.table}>
                <thead className={styles.header}>
                    <tr>
                        <th className={styles.names}>Customer Name</th>
                        <th className={styles.names}>Sale Credit Amount</th>
                        <th className={styles.names}>Credit Date</th>
                        <th className={styles.names}>saleId</th>
                        <th className={styles.names}>Action</th>
                    </tr>
                </thead>
                <tbody className={styles.body}>
                    {sortedCredit.map(item => {
                        const customerName = customer.find(c => c.customerId === item.customerId)?.customerName || "Unknown";
                        return (
                            <tr key={item.saleCreditId} onClick={() => {
                                setCreditHistory(item);
                                fetch(`${API_URL}/api/sale-credit/${item.saleCreditId}/payments`)
                                    .then(res => res.json())
                                    .then(data => setCreditPayments(Array.isArray(data) ? data : []))
                                    .catch(() => setCreditPayments([]));
                            }}>
                                <td className={styles.att}>{customerName}</td>
                                <td className={styles.att} >{item.saleCreditAmount}</td>
                                <td className={styles.att}>{item.saleDate}</td>
                                <td className={styles.att}>{item.saleId}</td>
                                <td className={styles.att}>
                                <button onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedCredit(item);
                                    setPayment({ saleCreditPaymentAmount: "" });
                                    fetch(`${API_URL}/api/sale-credit/${item.saleCreditId}/payments`)
                                        .then(res => res.json())
                                        .then(data => setCreditPayments(Array.isArray(data) ? data : []))
                                        .catch(() => setCreditPayments([]));
                                }} className={styles.submit} disabled={parseFloat(item.saleCreditAmount) === 0}>Pay</button></td>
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
                            <p>Total Amount to be payed:{selectedCredit.saleCreditAmount}</p>
                            <p>Last Paid Amount: {creditPayments.length > 0 ? creditPayments[creditPayments.length - 1].saleCreditPaymentAmount : "No payments yet"}</p>
                            <p>Payment left: {selectedCredit.saleCreditAmount}</p>
                            <label htmlFor="pay">Amount to pay: </label>
                            <input id="pay" type="number" min="0" step="0.01" value={payment.saleCreditPaymentAmount} disabled={isPaying} onChange={(e) => setPayment({...payment,saleCreditPaymentAmount: e.target.value})}/>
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
                                    <div key={p.saleCreditPaymentId || index}>
                                        <p>Date: {p.paymentDate} | Amount: {p.saleCreditPaymentAmount}</p>
                                    </div>
                                )) : <p>No payments made yet</p>}
                            </div>
                        </div>
                    )}
        </div>
    )
}
export default CustomerCredit;
