import { useState } from "react"
import styles from "./product.module.css"
import { FaTimes } from "react-icons/fa";
import { API_URL, apiFetch } from "../../client";
import toast from "react-hot-toast";

function Customers(){
   const [customer, setCustomer] = useState([]);
   const [searchTerm, setSearchTerm] = useState("");
   const [filteredBy, setFilteredBy] = useState("date")
   const [selectedCustomer, setSelectedCustomer] = useState(null)
   const [editData, setEditData] = useState(null)
   const [deleteError, setDeleteError] = useState("")
   const [showAddModel, setShowAddModel] = useState(false)
   const [newCustomer,setNewCustomer] = useState({
    customerId:"",
    customerName:"",
    customerPhoneNumber:""
   })
   const [loading, setLoading] = useState(false);
   const [loaded, setLoaded] = useState(false);
   const [isSaving, setIsSaving] = useState(false);
   const [isEditing, setIsEditing] = useState(false);

    const fetchCustomer = async () => {
        setLoading(true);
        try {
            const response = await apiFetch(`${API_URL}/api/customer`);
            const data = await response.json();
            setCustomer(Array.isArray(data) ? data : []);
            setLoaded(true);
        } catch {
            toast.error("Failed to load customers");
        } finally {
            setLoading(false);
        }
    };

    const sortedCustomer = [...customer].sort((a, b) => {
        if (filteredBy === "name") {
          return (a.customerName || "").localeCompare(b.customerName || "");
        } else if (filteredBy === "phone-number") {
          return String(a.customerPhoneNumber || "").localeCompare(String(b.customerPhoneNumber || ""));
        }
    return 0;
    });

    return(
        <div>
            <div className={styles.top}>
                <div>
                    <h1 className={styles.title}>Customers</h1>
                </div>
                <div className={styles.topActions}>
                    <button type="button" className={styles.secondaryButton} onClick={fetchCustomer} disabled={loading}>{loading ? "Loading..." : "Refresh"}</button>
                    <button type="button" className={styles.addButton} onClick={()=>{setShowAddModel(true)}}>Add customer</button>
                </div>
                    {showAddModel && (
                    <div className={styles.overlay}>
                        <div className={styles.model}>
                            <button type="button" onClick={() => {
                                if (isSaving) return;
                                setShowAddModel(false);
                                setNewCustomer({ customerId:"", customerName: "", customerPhoneNumber: "" });
                            }} className={styles.closeBtn} disabled={isSaving}>
                                <FaTimes/>
                            </button>
                            <label htmlFor="customerId">Customer ID</label>
                            <input id="customerId" value={newCustomer.customerId} onChange={(e) => setNewCustomer({...newCustomer, customerId: e.target.value})} />

                            <label htmlFor="Name">Customer Name</label>
                            <input id="Name" value={newCustomer.customerName} onChange={(e) => setNewCustomer({...newCustomer, customerName: e.target.value})} />

                            <label htmlFor="phone_number">Phone Number</label>
                            <input id="phone_number" value={newCustomer.customerPhoneNumber} onChange={(e) => setNewCustomer({...newCustomer, customerPhoneNumber: e.target.value})}/>

                            <button type="submit" className={styles.submit} disabled={isSaving} onClick={async ()=>{
                                if (isSaving) return;
                                setIsSaving(true);
                                try {
                                    const res = await apiFetch(`${API_URL}/api/customer`,{
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify(newCustomer)
                                    });
                                    const data = await res.json().catch(() => ({}));
                                    if (!res.ok) {
                                        throw new Error(data.message || "Failed to add data");
                                    }
                                    setShowAddModel(false)
                                    setNewCustomer({ customerId:"", customerName: "", customerPhoneNumber: "" });
                                    await fetchCustomer();
                                    toast.success("Customer added successfully")
                                } catch (err) {
                                    toast.error(err.message);
                                } finally {
                                    setIsSaving(false);
                                }
                            }}>{isSaving ? "Saving..." : "Save"}</button>
                        </div>
                    </div>
                    )}
            </div>

            <div className={styles.adjust}>
                <input type="text" placeholder="Search..." className={styles.search} onChange={(e)=>setSearchTerm(e.target.value)}/>
                <select className={styles.filter} onChange={(e)=>setFilteredBy(e.target.value)}>
                    <option value="">Sort by</option>
                    <option value="phone-number">Phone Number</option>
                    <option value="name">Name</option>
                </select>
            </div>
            <table className={styles.table}>
                <thead className={styles.header}>
                    <tr>
                        <th className={styles.names}>Name</th>
                        <th className={styles.names}>Phone Number</th>
                    </tr>
                </thead>
                <tbody className={styles.body}>
                    {sortedCustomer.filter(item => (item.customerName || "").toLowerCase().includes(searchTerm.toLowerCase()))
                    .map(item=>(
                    <tr key={item.customerId} onClick={() => {
                        if (Number(item.customerId) === 0) {
                            toast("Walk-in Customer is a system record");
                            return;
                        }
                        setSelectedCustomer(item);setEditData(item); setDeleteError("");
                    }}>
                    <td className={styles.att}>{item.customerName}{Number(item.customerId) === 0 && " (system)"}</td>
                    <td className={styles.att}>{item.customerPhoneNumber}</td>
                    </tr>
                    ))}
                </tbody>
            </table>
            {!loading && loaded && customer.length === 0 && <p className={styles.emptyState}>No customers found.</p>}
            {!loaded && !loading && <p className={styles.emptyState}>Click Refresh to load customers.</p>}
            {
                selectedCustomer && editData && (
                    <div className={styles.overlay}>
                        <div className={styles.model}>
                            <button type="button" onClick={() => { if (isEditing) return; setSelectedCustomer(null); }}  className={styles.closeBtn} disabled={isEditing}>
                                <FaTimes/>
                            </button>
                            <label htmlFor="editCustomerId">Customer ID</label>
                            <input id="editCustomerId" value={editData.customerId} disabled />

                            <label htmlFor="editName">Customer Name</label>
                            <input id="editName" value={editData.customerName || ""} onChange={(e) => setEditData({...editData, customerName: e.target.value})} />

                            <label htmlFor="editPhone">Phone Number</label>
                            <input id="editPhone" value={editData.customerPhoneNumber || ""} onChange={(e) => setEditData({...editData, customerPhoneNumber: e.target.value})} />

                            {deleteError && <p style={{ color: "#E53935", fontSize: "14px" }}>{deleteError}</p>}

                            <div className={styles.modelButton}>
                                <button type="submit" className={styles.submit} disabled={isEditing}
                                        onClick={async () => {
                                        if (isEditing) return;
                                        setIsEditing(true);
                                        try {
                                            const res = await apiFetch(`${API_URL}/api/customer/${editData.customerId}`, {
                                                method: 'PUT',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify(editData)
                                            });
                                            const data = await res.json().catch(() => ({}));
                                            if (!res.ok) {
                                                throw new Error(data.message || "Failed to edit customer data");
                                            }
                                            setSelectedCustomer(null)
                                            await fetchCustomer();
                                            toast.success("Customer edited successfully")
                                        } catch (err) {
                                            toast.error(err.message);
                                        } finally {
                                            setIsEditing(false);
                                        }
                                        }}>
                                        {isEditing ? "Saving..." : "Edit"}</button>
                                <button type="button" className={styles.delete}
                                onClick={()=>{
                                    setDeleteError("This customer cannot be deleted because they have associated sales records.")
                                }}
                                >Delete</button>
                            </div>
                        </div>
                    </div>
                )
            }
        </div>
    )
}

export default Customers
