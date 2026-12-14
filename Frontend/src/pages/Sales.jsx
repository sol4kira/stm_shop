import { useState,useEffect } from "react";
import styles from "./product.module.css";
import saleStyle from "./sales.module.css";
import { FaTimes } from "react-icons/fa";
import { API_URL } from "../../client";
import toast from "react-hot-toast";

function Sales(){

    const [modal, showModal] = useState(false);
    const [customers, setCustomer] = useState([]);
    const [customerId, setCustomerId] = useState("");
    const [allProducts, setAllProducts] = useState([]);
    const [productInput, setProductInput] = useState([{ productId: "", productName: "", quantity: "", salePrice: "" }]);
    const [selectedProductId, setSelectedProductId] = useState("");
    const [sales, setSales]= useState([]);
    const [payment,setPayment]= useState({
        salePaymentAmount:"",
        salePaymentType: "cash",
    });
    const [selectedSales, setSelectedSales] = useState(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    
        const fetchSales = () => {
                                    fetch(`${API_URL}/api/sales`)
                                    .then(response => response.json())
                                    .then(data => setSales(Array.isArray(data) ? data : []))
                                    .catch(() => toast.error("Failed to load sales"));
                                };

    useEffect(() => {
        fetchSales();

        fetch(`${API_URL}/api/customer`)
        .then(response=>response.json())
        .then(data=>setCustomer(Array.isArray(data) ? data : []))
        .catch(() => toast.error("Failed to load customers"));

        fetch(`${API_URL}/api/product`)
        .then(response=>response.json())
        .then(data=>setAllProducts(Array.isArray(data) ? data : []))
        .catch(() => toast.error("Failed to load products"));
    },[])

    function handleSearch(e){
        setSearchTerm(e.target.value);
    };
    const [searchTerm, setSearchTerm] = useState("");
    const [filterBy, setFilterBy] = useState("date");
    const [paymentFilter, setPaymentFilter] = useState("");
    const sortedSales = [...sales].sort((a, b) => {
        if (filterBy === "name") {
          return (a.customerName || "").localeCompare(b.customerName || "");
        } else if (filterBy === "amount") {
          return a.saleTotalAmount - b.saleTotalAmount;
        } else if (filterBy === "id") {
          return a.saleId - b.saleId;
        }
        return String(b.saleDate || "").localeCompare(String(a.saleDate || ""));
      });
    const [stockError, setStockError] = useState(false);
    const totalSaleAmount = productInput.reduce((sum, item) => sum + (Number(item.quantity || 0) * Number(item.salePrice || 0)), 0);
    
    const addProduct = () => {
        const selected = allProducts.find(p => p.productId === parseInt(selectedProductId));
        if (!selected) return;
        if (productInput.find(p => p.productId === selected.productId)) return;

        setProductInput([...productInput, { 
            productId: selected.productId, 
            productName: selected.productName, 
            quantity: "", 
            salePrice: Number(selected.productSellingPrice ?? 0) 
        }]);
        setSelectedProductId("");
    };

    const removeProduct = (productId) => {
        setProductInput(productInput.filter(p => p.productId !== productId));
    };

    const handleItemChange = (index, field, value) => {
        const updated = [...productInput];
        updated[index][field] = value;
        setProductInput(updated);

        const product = allProducts.find(p => p.productId === updated[index].productId);
        if (field === "quantity" && product && parseInt(value) > product.productQuantity) {
            setStockError(true);
        } else {
            setStockError(false);
        }
    };

    const closeModal = () => {
        if (isSubmitting) return;
        showModal(false);
    };

    const submitSale = async () => {
        if (isSubmitting || hasStockError || hasPaymentError || hasCustomerError) return;
        const items = productInput.filter(i => i.productId && i.quantity && i.salePrice);
        if (items.length === 0) {
            toast.error("Add at least one valid item");
            return;
        }
        setIsSubmitting(true);
        try {
            const requestId = (globalThis.crypto?.randomUUID?.() || `sale-${Date.now()}-${Math.random().toString(16).slice(2)}`);
            const res = await fetch(`${API_URL}/api/sales`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    customerId: customerId || 9,
                    items: items.map((i) => ({
                        productId: i.productId,
                        quantity: Number(i.quantity),
                        salePrice: Number(i.salePrice),
                    })),
                    payment: {
                        salePaymentType: payment.salePaymentType,
                        salePaymentAmount: Number(payment.salePaymentAmount || 0),
                    },
                    credit: {
                        saleCreditAmount: totalSaleAmount - Number(payment.salePaymentAmount || 0),
                        saleCreditDueDate: credit.saleCreditDueDate
                    },
                    requestId,
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.message || 'Failed to create sale');
            }
            showModal(false);
            setProductInput([{ productId: "", productName: "", quantity: "", salePrice: "" }]);
            setPayment({ salePaymentType: "cash", salePaymentAmount: "" });
            setCredit({ saleCreditDueDate: "" });
            setSelectedProductId("");
            fetchSales();
            toast.success(data.idempotent ? 'Sale already recorded' : 'Sale created successfully');
        } catch (err) {
            toast.error(err.message || "Failed to create sale");
        } finally {
            setIsSubmitting(false);
        }
    };

    const [credit,setCredit] = useState({
        saleCreditDueDate:""
    });
    const hasCustomerError = payment.salePaymentType === "credit" && (!customerId || customerId === "9");
    const totalAmount = productInput.reduce((sum, item) => {
                        return sum + (item.quantity * item.salePrice);
                        }, 0);
    const hasPaymentError = parseFloat(payment.salePaymentAmount || 0) !== totalSaleAmount && payment.salePaymentType !== "credit";
    const hasStockError = productInput.some(item => {
                        const product = allProducts.find(p => p.productId === parseInt(item.productId));
                        return product && parseInt(item.quantity) > product.productQuantity;
                    });
    return(
        <div>
            <div className={styles.top}>
                <h1 className={styles.title}>Sales</h1>
                <button className={styles.add} onClick={() => showModal(true)}>+Add Sale</button>
            </div>

            <div className={styles.adjust}>
                <input type="text" placeholder="Search..." className={styles.search} onChange={handleSearch}/>
                <select className={styles.filter} onChange={(e) => setFilterBy(e.target.value)}>
                    <option value="">--Filter by--</option>
                    <option value="date">Date</option>
                    <option value="name">Name</option>
                    <option value="amount">Amount</option>
                    <option value="id">ID</option>
                </select>
                <select className={styles.filter} onChange={(e) => setPaymentFilter(e.target.value)}>
                    <option value="">All Payments</option>
                    <option value="cash">Cash</option>
                    <option value="mobile_banking">Mobile Banking</option>
                    <option value="credit">Credit</option>
                </select>
            </div>

            {modal && <div className={styles.overlay}>
                        <div className={styles.model}>
                            <div className={styles.modelHeder}>
                                <h4>Add Sale</h4>
                                <button onClick={closeModal} type="button" disabled={isSubmitting}><FaTimes/></button>
                            </div>
                            <div className={styles.modelForm}>
                                <label className={styles.productName} htmlFor="name">Customer Name: </label>
                                <select className={styles.proName} name="name" id="name" value={customerId} onChange={(e)=>setCustomerId(e.target.value)}>
                                    <option value="">--Select--</option>
                                    {customers.map(c=>{
                                        return <option key={c.customerId} value={c.customerId}>
                                            {c.customerName}
                                        </option>
                                    })}
                                </select>

                                <label>Product: </label>
                                <div className={saleStyle.adjust}>
                                    <select value={selectedProductId} onChange={(e) => setSelectedProductId(e.target.value)}>
                                        <option value="">--Select--</option>
                                        {allProducts.filter(p => p.productQuantity > 0 || Number(p.isActive) === 1).map(p => (
                                            <option key={p.productId} value={p.productId}>{p.productName}</option>
                                        ))}
                                    </select>
                                    <button type="button" className={saleStyle.addBtn} onClick={addProduct}>+ Add</button>
                                </div>

                                {productInput.filter(p => p.productId).map((item, index) => (
                                    <div key={item.productId} className={saleStyle.productRow}>
                                        <span>{item.productName}</span>
                                        <input type="number" placeholder="Qty" value={item.quantity} onChange={(e) => handleItemChange(index, "quantity", e.target.value)} />
                                        <input type="number" placeholder="Price" value={item.salePrice} onChange={(e) => handleItemChange(index, "salePrice", e.target.value)} />
                                        <button type="button" className={saleStyle.removeBtn} onClick={() => removeProduct(item.productId)}>x</button>
                                        {(() => {
                                            const product = allProducts.find(p => p.productId === parseInt(item.productId));
                                            if (product && parseInt(item.quantity) > product.productQuantity) {
                                                return <p style={{ color: "red", fontSize: "12px" }}>Only {product.productQuantity} in stock</p>;
                                            }
                                            return null;
                                        })()}
                                    </div>
                                ))}

                                <label htmlFor="paymentMethod">Payment Method: </label>
                                <select id= "paymentMethod" value={payment.salePaymentType} onChange={(e)=>setPayment({...payment,salePaymentType: e.target.value})}>
                                    <option value="cash">Cash</option>
                                    <option value="mobile_banking">Mobile Banking</option>
                                    <option value="credit">Credit</option>
                                </select>
                                <label htmlFor="payedAmount">Payed Amount:</label>
                                <input type="text" id="payedAmount" value={payment.salePaymentAmount} onChange={(e)=>setPayment({...payment,salePaymentAmount:e.target.value})}/>
                                {payment.salePaymentType === "credit" && (
                                    <div className={saleStyle.creditSection}>
                                        <p className={saleStyle.creditTitle}>Credit Details</p>
                                        
                                        <label htmlFor="creditAmount">Credit Amount: </label>
                                        <input type="text" id="creditAmount" value={totalAmount-payment.salePaymentAmount} readOnly onChange={(e)=>setCredit({...credit,saleCreditAmount:e.target.value})}/>
                                        
                                        <label htmlFor="DueDate">Due Date: </label>
                                        <input type="date" id="DueDate" value={credit.saleCreditDueDate} onChange={(e)=>setCredit({...credit,saleCreditDueDate:e.target.value})}/>
                                    </div>
                                )}
                                {hasPaymentError && (
                                    <p style={{ color: "red", fontSize: "12px" }}>Payed amount must equal total amount ({totalSaleAmount})</p>
                                )}
                                {payment.salePaymentType === "credit" && (!customerId || customerId === "9") && (
                                    <p style={{ color: "red", fontSize: "12px" }}>Please select a registered customer for credit sales</p>
                                )}
                                <p className={saleStyle.total}>Total: {totalSaleAmount} birr</p>
                            </div>
                            <button type="button" className={saleStyle.submit} disabled={isSubmitting || hasStockError || hasPaymentError||hasCustomerError} onClick={submitSale}>{isSubmitting ? "Saving..." : "Submit"}</button>
                        </div>
                    </div>}
                    <table className={styles.table}>
                        <thead className={styles.header}>
                            <tr>
                                <th className={styles.names}>ID</th>
                                <th className={styles.names}>Date</th>
                                <th className={styles.names}>Amount</th>
                                <th className={styles.names}>Payment</th>
                            </tr>
                        </thead>
                        <tbody className={styles.body}>
                            {sortedSales.filter(item => {
                                const matchesSearch = String(item.saleId).includes(searchTerm) || String(item.saleDate).includes(searchTerm);
                                const matchesPayment = paymentFilter === "" || item.salePaymentType === paymentFilter;
                                return matchesSearch && matchesPayment;
                            }).map(item =>(
                                <tr key={item.saleId} onClick={() => {
                                    setSelectedSales(null);
                                    fetch(`${API_URL}/api/sales/${item.saleId}`)
                                        .then(res => res.json())
                                        .then(data => setSelectedSales(data))
                                        .catch(() => toast.error("Failed to load sale details"));
                                }} style={{ cursor: "pointer" }}>
                                    <td className={styles.att}>{item.saleId}</td>
                                    <td className={styles.att}>{item.saleDate}</td>
                                    <td className={styles.att}>{item.saleTotalAmount}</td>
                                    <td className={styles.att}>{item.salePaymentType}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {selectedSales && (
                    <div className={styles.overlay}>
                        <div className={styles.model}>
                            <button onClick={() => setSelectedSales(null)} className={styles.closeBtn}><FaTimes/></button>
                            <h3>Sale Details</h3>
                            <div className={styles.modelForm}>
                                <label>Sale Date: </label>
                                <input value={selectedSales.sales[0].saleDate} disabled/>
                                <label>Payment Method: </label>
                                <input value={selectedSales.payment[0].salePaymentType} disabled/>
                                <label>Amount Paid: </label>
                                <input value={selectedSales.sales[0].saleTotalAmount} disabled/>
                                <label>Quantity: </label>
                                <input value={selectedSales.items.reduce((sum, item) => sum + item.quantity, 0)} disabled/>
                                <label>Customer Name: </label>
                                <input value={customers.find(c => c.customerId === selectedSales.sales[0].customerId)?.customerName || "Walk-in"} disabled/>
                                <label>Sale Time: </label>
                                <input value={selectedSales.sales[0].saleTime} disabled/>
                                <h4 className={saleStyle.sectionTitle}>Products</h4>
                                <div className={saleStyle.productList}>
                                    {selectedSales.items.map((item, index) => {
                                        const product = allProducts.find(p => p.productId === item.ProductId);
                                        return (
                                            <div key={index} className={saleStyle.productCard}>
                                                <p className={saleStyle.productName}>{product?.productName || "Unknown"}</p>
                                                <div className={saleStyle.productDetails}>
                                                    <span>Qty: {item.quantity}</span>
                                                    <span>Price: {item.salePrice} birr</span>
                                                    <span>Subtotal: {item.quantity * item.salePrice} birr</span>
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
