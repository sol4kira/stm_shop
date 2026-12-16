import { useState } from "react"
import styles from "./product.module.css"
import { FaTimes } from "react-icons/fa";
import { API_URL, apiFetch } from "../../client";
import toast from "react-hot-toast";

function Suppliers(){
   const [supplier, setSupplier] = useState([]);
   const [searchTerm, setSearchTerm] = useState("");
   const [filteredBy, setFilteredBy] = useState("date")
   const [selectedSupplier, setSelectedSupplier] = useState(null)
   const [editData, setEditData] = useState(null)
   const [deleteError, setDeleteError] = useState("")
   const [showAddModel, setShowAddModel] = useState(false)
   const [newSupplier,setNewSupplier] = useState({
    supplierName:"",
    supplierPhoneNumber:""
   })
   const [loading, setLoading] = useState(false);
   const [loaded, setLoaded] = useState(false);
   const [isSaving, setIsSaving] = useState(false);
   const [isEditing, setIsEditing] = useState(false);

    const fetchSupplier = async () => {
        setLoading(true);
        try {
            const response = await apiFetch(`${API_URL}/api/supplier`);
            const data = await response.json();
            setSupplier(Array.isArray(data) ? data : []);
            setLoaded(true);
        } catch {
            toast.error("Failed to load suppliers");
        } finally {
            setLoading(false);
        }
    };

    const sortSupplier = [...supplier].sort((a, b) => {
        if (filteredBy === "name") {
          return (a.supplierName || "").localeCompare(b.supplierName || "");
        } else if (filteredBy === "phone-number") {
          return String(a.supplierPhoneNumber || "").localeCompare(String(b.supplierPhoneNumber || ""));
        }
    return 0;
    });

    return(
        <div>
            <div className={styles.top}>
                <div>
                    <h1 className={styles.title}>Suppliers</h1>
                </div>
                <div className={styles.topActions}>
                    <button type="button" className={styles.secondaryButton} onClick={fetchSupplier} disabled={loading}>{loading ? "Loading..." : "Refresh"}</button>
                    <button type="button" className={styles.addButton} onClick={()=>{setShowAddModel(true)}}>Add supplier</button>
                </div>
                    {showAddModel && (
                    <div className={styles.overlay}>
                        <div className={styles.model}>
                            <button type="button" onClick={() => {
                                if (isSaving) return;
                                setShowAddModel(false);
                                setNewSupplier({ supplierName: "", supplierPhoneNumber: "" });
                            }} className={styles.closeBtn} disabled={isSaving}>
                                <FaTimes/>
                            </button>
                            <label htmlFor="Name">Supplier Name</label>
                            <input id="Name" value={newSupplier.supplierName} onChange={(e) => setNewSupplier({...newSupplier, supplierName: e.target.value})} />

                            <label htmlFor="phone_number">Phone Number</label>
                            <input id="phone_number" value={newSupplier.supplierPhoneNumber} onChange={(e) => setNewSupplier({...newSupplier, supplierPhoneNumber: e.target.value})}/>

                            <button type="submit" className={styles.submit} disabled={isSaving} onClick={async ()=>{
                                if (isSaving) return;
                                setIsSaving(true);
                                try {
                                    const res = await apiFetch(`${API_URL}/api/supplier`,{
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify(newSupplier)
                                    });
                                    const data = await res.json().catch(() => ({}));
                                    if (!res.ok) {
                                        throw new Error(data.message || 'Something went wrong');
                                    }
                                    setShowAddModel(false)
                                    setNewSupplier({ supplierName: "", supplierPhoneNumber: "" });
                                    await fetchSupplier();
                                    toast.success('Supplier added successfully');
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
                    {sortSupplier.filter(item => (item.supplierName || "").toLowerCase().includes(searchTerm.toLowerCase()))
                    .map(item=>(
                    <tr key={item.supplierId} onClick={() => { setSelectedSupplier(item);setEditData(item); setDeleteError("");}}>
                    <td className={styles.att}>{item.supplierName}</td>
                    <td className={styles.att}>{item.supplierPhoneNumber}</td>
                    </tr>
                    ))}
                </tbody>
            </table>
            {!loading && loaded && supplier.length === 0 && <p className={styles.emptyState}>No suppliers found.</p>}
            {!loaded && !loading && <p className={styles.emptyState}>Click Refresh to load suppliers.</p>}
            {
                selectedSupplier && editData && (
                    <div className={styles.overlay}>
                        <div className={styles.model}>
                            <button type="button" onClick={() => { if (isEditing) return; setSelectedSupplier(null); }}  className={styles.closeBtn} disabled={isEditing}>
                                <FaTimes/>
                            </button>
                            <label htmlFor="editName">Supplier Name</label>
                            <input id="editName" value={editData.supplierName || ""} onChange={(e) => setEditData({...editData, supplierName: e.target.value})} />

                            <label htmlFor="editPhone">Phone Number</label>
                            <input id="editPhone" value={editData.supplierPhoneNumber || ""} onChange={(e) => setEditData({...editData, supplierPhoneNumber: e.target.value})} />

                            {deleteError && <p style={{ color: "#E53935", fontSize: "14px" }}>{deleteError}</p>}

                            <div className={styles.modelButton}>
                                <button type="submit"className={styles.submit} disabled={isEditing}
                                        onClick={async () => {
                                        if (isEditing) return;
                                        setIsEditing(true);
                                        try {
                                            const res = await apiFetch(`${API_URL}/api/supplier/${editData.supplierId}`, {
                                                method: 'PUT',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify(editData)
                                            });
                                            const data = await res.json().catch(() => ({}));
                                            if (!res.ok) {
                                                throw new Error(data.message || 'Failed to edit supplier data');
                                            }
                                            setSelectedSupplier(null)
                                            await fetchSupplier();
                                            toast.success('Supplier updated successfully');
                                        } catch (err) {
                                            toast.error(err.message);
                                        } finally {
                                            setIsEditing(false);
                                        }
                                        }}>
                                        {isEditing ? "Saving..." : "Edit"}</button>
                                <button type="button" className={styles.delete}
                                onClick={()=>{
                                    setDeleteError("This supplier cannot be deleted because it is associated with products and a purchase record.")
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

export default Suppliers
