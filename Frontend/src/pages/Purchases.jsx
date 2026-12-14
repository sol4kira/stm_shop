import { useState,useEffect } from "react"
import styles from "./product.module.css"
import purchaseStyle from "./sales.module.css"
import { FaTimes } from "react-icons/fa";
import { FaTrash } from "react-icons/fa";
import { API_URL } from "../../client";
import toast from "react-hot-toast";

function Purchase(){
    const [purchase,setPurchase] = useState([]);
    const [items, setItems] = useState([{ productId: "", quantity: "", purchasePrice: "" }]);
    const [searchTerm, setSearchTerm] = useState("");
    const [paymentFilter, setPaymentFilter] = useState("");
    const [selectedPurchase, setSelectedPurchase] = useState(null)
    const [filteredBy,setFilteredBy] = useState("")
    const [showAddModel, setShowAddModel] = useState(false);
    const [supplierId, setSupplierId] = useState("");
    const [product, setProduct] = useState([]);
    const [payment, setPayment] = useState({
        purchasePaymentType: "cash",
        purchasePaymentAmount: ""
    });
    const [newProduct, setNewProduct] = useState({
    productName: "",
    color: "",
    productType: "",
    productDescription: "",
    productPurchasingPrice: 0,
    productSellingPrice: 0,
    productQuantity: 0
    });
    const [supplier, setSupplier] = useState([]);
    const [credit, setCredit] = useState({
    purchaseCreditAmount: "",
    purchaseCreditDueDate: ""
    });
    const [showNewProduct, setShowNewProduct] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);

    function handleChange(e){
        setSearchTerm(e.target.value)
    }

    const fetchPurchase = () =>{
                fetch(`${API_URL}/api/purchase`)
                .then(response=>response.json())
                .then(data=>setPurchase(Array.isArray(data) ? data : []))
                .catch(() => toast.error("Failed to load purchases"));
            }
        useEffect(()=>{
            fetchPurchase()
            fetch(`${API_URL}/api/product`)
            .then(res=>res.json())
            .then(data=>setProduct(Array.isArray(data) ? data : []))
            .catch(() => toast.error("Failed to load products"));

            fetch(`${API_URL}/api/supplier`)
            .then(res=>res.json())
            .then(data=>setSupplier(Array.isArray(data) ? data : []))
            .catch(() => toast.error("Failed to load suppliers"));
        },[])

    const handleItemChange = (index, field, value) => {
    const newItems = [...items];
    newItems[index][field] = value;
    if (field === "productId") {
        const selected = product.find(p => p.productId === parseInt(value));
        newItems[index].purchasePrice = selected ? Number(selected.productPurchasingPrice ?? 0) : "";
    }
    setItems(newItems);
    };

    const closeModal = () => {
        if (isSubmitting) return;
        setShowAddModel(false);
    };

    const handleSubmit = async () => {
        if (isSubmitting || hasPaymentError || hasCreditError) return;
        const validItems = items.filter(i => i.productId && i.quantity && i.purchasePrice);
        if (validItems.length === 0) {
            toast.error("Add at least one valid item");
            return;
        }
        setIsSubmitting(true);
        try {
            const requestId = (globalThis.crypto?.randomUUID?.() || `purchase-${Date.now()}-${Math.random().toString(16).slice(2)}`);
            const res = await fetch(`${API_URL}/api/purchase`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    supplierId: supplierId || 4,
                    items: validItems.map((i) => ({
                        productId: i.productId,
                        quantity: Number(i.quantity),
                        purchasePrice: Number(i.purchasePrice),
                    })),
                    payment: {
                        purchasePaymentType: payment.purchasePaymentType,
                        purchasePaymentAmount: Number(payment.purchasePaymentAmount || 0),
                    },
                    credit: {
                        purchaseCreditAmount: totalAmount - Number(payment.purchasePaymentAmount || 0),
                        purchaseCreditDueDate: credit.purchaseCreditDueDate,
                    },
                    requestId,
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.message || "Failed to create purchase");
            }
            setShowAddModel(false);
            fetchPurchase();
            setItems([{ productId: "", quantity: "", purchasePrice: "" }]);
            setSupplierId("");
            setPayment({ purchasePaymentType: "cash", purchasePaymentAmount: "" });
            setCredit({ purchaseCreditAmount: "", purchaseCreditDueDate: "" });
            toast.success(data.idempotent ? "Purchase already recorded" : "Purchase created successfully");
        } catch (err) {
            toast.error(err.message || "Failed to create purchase");
        } finally {
            setIsSubmitting(false);
        }
    };

    const totalAmount = items.reduce((sum, item) => {
                        return sum + (item.quantity * item.purchasePrice);
                        }, 0);
    const hasPaymentError = parseFloat(payment.purchasePaymentAmount || 0) !== totalAmount && payment.purchasePaymentType !== "credit";
    const hasCreditError = payment.purchasePaymentType === "credit" && (!supplierId || supplierId === "4");
    return(
        <div>
            <div className={styles.top}>
                <h1 className={styles.title}>Purchases</h1>
                <button className={styles.add} onClick={() => setShowAddModel(true)}>+Add Purchase</button>
            </div>

            <div className={styles.adjust}>
                <input type="text" placeholder="Search..." className={styles.search} onChange={handleChange}/>
                <select className={styles.filter} onChange={(e) => setFilteredBy(e.target.value)}>
                    <option value="">--Filter by--</option>
                    <option value="date">Date</option>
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

            {showAddModel && <div className={styles.overlay}>
                                    <div className={styles.model}>
                                        <div className={styles.modelHeder}>
                                            <h4>Add Purchase</h4>
                                            <button onClick={closeModal} type="button" disabled={isSubmitting}><FaTimes/></button>
                                        </div>
                                        <div className={styles.modelForm}>
                                            <label className={styles.productName} htmlFor="name">Supplier Name: </label>
                                            <select name="name" id="name" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                                                <option value="">--Select--</option>
                                                {supplier.map(s=>(
                                                    <option key={s.supplierId} value={s.supplierId}>
                                                        {s.supplierName}
                                                    </option>
                                                ))}
                                            </select>
            
                                            <label>Products: </label>
                                            <select onChange={(e) => {
                                                        const existing = items.find(i => i.productId === e.target.value);
                                                        if (existing) return;
                                                        const selected = product.find(p => p.productId === parseInt(e.target.value));
                                                        setItems([...items, { 
                                                            productId: e.target.value, 
                                                            quantity: "", 
                                                            purchasePrice: selected ? Number(selected.productPurchasingPrice ?? 0) : "" 
                                                        }]);
                                                    }}>
                                                <option value="">--Select--</option>
                                                {product.map(p => (
                                                    <option key={p.productId} value={p.productId}>{p.productName}</option>
                                                ))}
                                            </select>

                                            {items.filter(i => i.productId).map((item, index) => (
                                                <div key={index} style={{ display: "flex", gap: "10px", marginTop: "8px" }}>
                                                    <span>{product.find(p => p.productId === parseInt(item.productId))?.productName}</span>
                                                    <input type="number" placeholder="Qty" value={item.quantity} onChange={(e) => handleItemChange(index, "quantity", e.target.value)} />
                                                    <input type="number" placeholder="Price" value={item.purchasePrice} onChange={(e) => handleItemChange(index, "purchasePrice", e.target.value)} />
                                                    <button onClick={() => setItems(items.filter((_, i) => i !== index))} type="button"><FaTrash/></button>
                                                </div>
                                            ))}
                                            <div>
                                            <button type="button" className={styles.add} onClick={() => setShowNewProduct(!showNewProduct)}>+ New Product</button>
                                            {showNewProduct && (
                                                <div className={styles.newProductSection}>
                                                    <input placeholder="Product Name" value={newProduct.productName} onChange={(e) => setNewProduct({...newProduct, productName: e.target.value})} />
                                                    <input placeholder="Product Type" value={newProduct.productType} onChange={(e) => setNewProduct({...newProduct, productType: e.target.value})} />
                                                    <input placeholder="Description" value={newProduct.productDescription} onChange={(e) => setNewProduct({...newProduct, productDescription: e.target.value})} />
                                                    <input type="number" placeholder="Purchase Price" value={newProduct.productPurchasingPrice} onChange={(e) => setNewProduct({...newProduct, productPurchasingPrice: e.target.value})} />
                                                    <input type="number" placeholder="Selling Price" value={newProduct.productSellingPrice} onChange={(e) => setNewProduct({...newProduct, productSellingPrice: e.target.value})} />
                                                    <input type="number" placeholder="Quantity" value={newProduct.productQuantity} onChange={(e) => setNewProduct({...newProduct, productQuantity: e.target.value})} />
                                                    <button type="button" className={styles.saveNewBtn} onClick={() => {
                                                        fetch(`${API_URL}/api/product`, {
                                                            method: "POST",
                                                            headers: { "Content-Type": "application/json" },
                                                            body: JSON.stringify(newProduct)
                                                        })
                                                        .then(res => res.json())
                                                        .then(data => {
                                                            setProduct([...product, { ...newProduct, productId: data.id }]);
                                                            setNewProduct({ productName: "", color: "", productType: "", productDescription: "", productPurchasingPrice: 0, productSellingPrice: 0, productQuantity: 0 });
                                                            setShowNewProduct(false);
                                                            toast.success("Product added");
                                                        })
                                                        .catch(() => toast.error("Failed to add product"));
                                                    }}>Save Product</button>
                                                </div>
                                            )}
                                        </div>
                                            <label htmlFor="paymentMethod">Payment Method: </label>
                                            <select id= "paymentMethod" value={payment.purchasePaymentType} onChange={(e) => setPayment({...payment, purchasePaymentType: e.target.value})}>
                                                <option value="cash">Cash</option>
                                                <option value="mobile_banking">Mobile Banking</option>
                                                <option value="credit">Credit</option>
                                            </select>
                                            <label htmlFor="payedAmount">Payed Amount:</label>
                                            <input type="text" id="payedAmount" value={payment.purchasePaymentAmount} onChange={(e) => setPayment({...payment, purchasePaymentAmount: e.target.value})} />
                                            {payment.purchasePaymentType === "credit" && (
                                                <div className={purchaseStyle.creditSection}>
                                                    <p className={purchaseStyle.creditTitle}>Credit Details</p>
                                                    
                                                    <label htmlFor="creditAmount">Credit Amount: </label>
                                                    <input type="text" id="creditAmount" value={totalAmount - payment.purchasePaymentAmount} readOnly onChange={(e) => setCredit({...credit, purchaseCreditAmount: e.target.value})} />
                                                    
                                                    <label htmlFor="DueDate">Due Date: </label>
                                                    <input type="date" id="DueDate" value={credit.purchaseCreditDueDate} onChange={(e) => setCredit({...credit, purchaseCreditDueDate: e.target.value})} />
                                                </div>
                                            )}
                                            {hasPaymentError && (
                                                <p style={{ color: "red", fontSize: "12px" }}>Payed amount must equal total amount ({totalAmount})</p>
                                            )}
                                            {hasCreditError && (
                                                <p style={{ color: "red", fontSize: "12px" }}>Please select a registered supplier for credit purchases</p>
                                            )}
                                            <p className={purchaseStyle.total}>Total: {totalAmount} birr</p>
                                        </div>
                                        <button type="button" className={purchaseStyle.submit} disabled={isSubmitting || hasPaymentError || hasCreditError} onClick={handleSubmit}>{isSubmitting ? "Saving..." : "Submit"}</button>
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
                    {[...purchase].sort((a, b) => {
                                    if (filteredBy === "date") return new Date(b.purchaseDate) - new Date(a.purchaseDate);
                                    if (filteredBy === "amount") return b.purchaseTotalAmount - a.purchaseTotalAmount;
                                    if (filteredBy === "id") return a.purchaseId - b.purchaseId;
                                    return 0;
                                }).filter(item => {
                        const matchesSearch = item.purchaseId.toString().includes(searchTerm) || item.purchaseDate.includes(searchTerm);
                        const matchesPayment = paymentFilter === "" || item.purchasePaymentType === paymentFilter;
                        return matchesSearch && matchesPayment;
                    }).map(item=>(
                        <tr key={item.purchaseId} onClick={() => {
                            setSelectedPurchase(null);
                            fetch(`${API_URL}/api/purchase/${item.purchaseId}`)
                                .then(res => res.json())
                                .then(data => setSelectedPurchase(data))
                                .catch(() => toast.error("Failed to load purchase details"));
                        }} style={{ cursor: "pointer" }}>
                            <td className={styles.att}>{item.purchaseId}</td>
                            <td className={styles.att}>{item.purchaseDate}</td>
                            <td className={styles.att}>{item.purchaseTotalAmount}</td>
                            <td className={styles.att}>{item.purchasePaymentType}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {selectedPurchase && (
                <div className={styles.overlay}>
                    <div className={styles.model}>
                        <button onClick={() => setSelectedPurchase(null)} className={styles.closeBtn}><FaTimes/></button>
                        <h3>Purchase Details</h3>
                        <div className={styles.modelForm}>
                            <label>Purchase Date: </label>
                            <input value={selectedPurchase.purchase[0].purchaseDate} disabled/>
                            <label>Payment Method: </label>
                            <input value={selectedPurchase.payment[0].purchasePaymentType} disabled/>
                            <label>Amount Paid: </label>
                            <input value={selectedPurchase.purchase[0].purchaseTotalAmount} disabled/>
                            <label>Quantity: </label>
                            <input value={selectedPurchase.items.reduce((sum, item) => sum + item.quantity, 0)} disabled/>
                            <label>Supplier Name: </label>
                            <input value={supplier.find(s => s.supplierId === selectedPurchase.purchase[0].supplierId)?.supplierName || "Unknown"} disabled/>
                            <label>Purchase Time: </label>
                            <input value={selectedPurchase.purchase[0].purchaseTime} disabled/>
                            <h4 className={purchaseStyle.sectionTitle}>Products</h4>
                            <div className={purchaseStyle.productList}>
                                {selectedPurchase.items.map((item, index) => {
                                    const prod = product.find(p => p.productId === item.ProductId);
                                    return (
                                        <div key={index} className={purchaseStyle.productCard}>
                                            <p className={purchaseStyle.productName}>{prod?.productName || "Unknown"}</p>
                                            <div className={purchaseStyle.productDetails}>
                                                <span>Qty: {item.quantity}</span>
                                                <span>Price: {item.purchasePrice} birr</span>
                                                <span>Subtotal: {item.quantity * item.purchasePrice} birr</span>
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
