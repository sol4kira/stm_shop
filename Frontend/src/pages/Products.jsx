import { useState } from "react"
import products from "./product.module.css"
import { FaTimes } from "react-icons/fa";
import { API_URL, apiFetch } from "../../client";
import { matchesSearch } from "../utils/search";
import toast from "react-hot-toast";

function Products(){
   const [product, setProduct] = useState([]);
   const [searchTerm, setSearchTerm] = useState("");
   const [filteredBy, setFilteredBy] = useState("date")
   const [selectedProduct, setSelectedProduct] = useState(null)
   const [editData, setEditData] = useState(null)
   const [deleteError, setDeleteError] = useState("")
   const [showAddModel, setShowAddModel] = useState(false)
   const [newProduct,setNewProduct] = useState({
    productName:"",
    productType:"",
    productPurchasingPrice:"",
    productSellingPrice:"",
    productQuantity:"",
    productDescription:"",
    color:""
   })
   const [loading, setLoading] = useState(false);
   const [loaded, setLoaded] = useState(false);
   const [isSaving, setIsSaving] = useState(false);
   const [isEditing, setIsEditing] = useState(false);

    const fetchProducts = async () => {
        setLoading(true);
        try {
            const response = await apiFetch(`${API_URL}/api/products`);
            const data = await response.json();
            setProduct(Array.isArray(data) ? data : []);
            setLoaded(true);
        } catch {
            toast.error("Failed to load products");
        } finally {
            setLoading(false);
        }
    };

    const sortedProducts = [...product].sort((a, b) => {
        if (filteredBy === "name") {
          return (a.productName || "").localeCompare(b.productName || "");
        } else if (filteredBy === "selling-price") {
          return Number(a.productSellingPrice || 0) - Number(b.productSellingPrice || 0);
        } else if (filteredBy === "purchase-price") {
          return Number(a.productPurchasingPrice || 0) - Number(b.productPurchasingPrice || 0);
        }
    return 0;
    });

    const visibleProducts = sortedProducts.filter((item) =>
        matchesSearch(searchTerm, [
            item.productName,
            item.productType,
            item.color,
            item.productDescription,
            item.productPurchasingPrice,
            item.productSellingPrice,
            item.productQuantity,
        ])
    );

    return(
        <div>
            <div className={products.top}>
                <div>
                    <h1 className={products.title}>Products</h1>
                </div>
                <div className={products.topActions}>
                    <button type="button" className={products.secondaryButton} onClick={fetchProducts} disabled={loading}>{loading ? "Loading..." : "Refresh"}</button>
                    <button type="button" className={products.addButton} onClick={()=>{setShowAddModel(true)}}>Add product</button>
                </div>
                    {showAddModel && (
                    <div className={products.overlay}>
                        <div className={products.model}>
                            <button type="button" onClick={() => {
                                if (isSaving) return;
                                setShowAddModel(false);
                                setNewProduct({
                                    productName: "",
                                    productType: "",
                                    productPurchasingPrice: "",
                                    productSellingPrice: "",
                                    productQuantity: "",
                                    color:"",
                                    productDescription: ""
                                });
                            }} className={products.closeBtn} disabled={isSaving}>
                                <FaTimes/>
                            </button>
                            <label htmlFor="Name">Product Name</label>
                            <input value={newProduct.productName} onChange={(e) => setNewProduct({...newProduct, productName: e.target.value})} />

                            <label htmlFor="type">Type</label>
                            <input value={newProduct.productType} onChange={(e) => setNewProduct({...newProduct, productType: e.target.value})}/>

                            <label htmlFor="purchasing-price">Purchasing Price</label>
                            <input value={newProduct.productPurchasingPrice} onChange={(e) => setNewProduct({...newProduct, productPurchasingPrice: e.target.value})}/>

                            <label htmlFor="selling-price">Selling Price</label>
                            <input value={newProduct.productSellingPrice} onChange={(e) => setNewProduct({...newProduct, productSellingPrice: e.target.value})}/>

                            <label htmlFor="quantity">Quantity</label>
                            <input value={newProduct.productQuantity} onChange={(e) => setNewProduct({...newProduct, productQuantity: e.target.value})}/>

                            <label htmlFor="color">Color</label>
                            <input value={newProduct.color || ""} onChange={(e) => setNewProduct({...newProduct, color: e.target.value})}/>

                            <label htmlFor="description">Product Description</label>
                            <textarea value={newProduct.productDescription} onChange={(e) => setNewProduct({...newProduct, productDescription: e.target.value})}/>

                            <button type="submit" className={products.submit} disabled={isSaving} onClick={async ()=>{
                                if (isSaving) return;
                                setIsSaving(true);
                                try {
                                    const res = await apiFetch(`${API_URL}/api/products`,{
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify(newProduct)
                                    });
                                    const data = await res.json().catch(() => ({}));
                                    if (!res.ok) {
                                        throw new Error(data.message || 'Failed to add data');
                                    }
                                    setShowAddModel(false)
                                    setNewProduct({
                                    productName: "",
                                    productType: "",
                                    productPurchasingPrice: "",
                                    productSellingPrice: "",
                                    productQuantity: "",
                                    color:"",
                                    productDescription: ""
                                    });
                                    await fetchProducts();
                                    toast.success("Product added successfully");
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

            <div className={products.adjust}>
                <input type="text" placeholder="Search name, type, color, price..." className={products.search} value={searchTerm} onChange={(e)=>setSearchTerm(e.target.value)}/>
                <select className={products.filter} onChange={(e)=>setFilteredBy(e.target.value)}>
                    <option value="">Sort by</option>
                    <option value="name">Name</option>
                    <option value="selling-price">Selling Price</option>
                    <option value="purchase-price">Purchase Price</option>
                </select>
            </div>
            <table className={products.table}>
                <thead className={products.header}>
                    <tr>
                        <th className={products.names}>Name</th>
                        <th className={products.names}>Purchasing Price</th>
                        <th className={products.names}>Selling Price</th>
                        <th className={products.names}>Color</th>
                        <th className={products.names}>Product Type</th>
                        <th className={products.names}>Product Quantity</th>
                        <th className={products.names}>Product Description</th>
                    </tr>
                </thead>
                <tbody className={products.body}>
                    {visibleProducts.map(item=>(
                    <tr key={item.productId} onClick={() => { setSelectedProduct(item);setEditData(item); setDeleteError("");}}>
                    <td className={products.att}>{item.productName}</td>
                    <td className={products.att}>{item.productPurchasingPrice}</td>
                    <td className={products.att}>{item.productSellingPrice}</td>
                    <td className={products.att}>{item.color}</td>
                    <td className={products.att}>{item.productType}</td>
                    <td className={products.att}>{item.productQuantity}</td>
                    <td className={products.att}>{item.productDescription}</td>
                    </tr>
                    ))}
                </tbody>
            </table>
            {!loading && loaded && product.length === 0 && <p className={products.emptyState}>No products loaded yet. Use Refresh after adding data or check the connection.</p>}
            {!loading && loaded && product.length > 0 && visibleProducts.length === 0 && <p className={products.emptyState}>No products match your search.</p>}
            {!loaded && !loading && <p className={products.emptyState}>Click Refresh to load products.</p>}
            {
                selectedProduct && editData && (
                    <div className={products.overlay}>
                        <div className={products.model}>
                            <button type="button" onClick={() => { if (isEditing) return; setSelectedProduct(null); }}  className={products.closeBtn} disabled={isEditing}>
                                <FaTimes/>
                            </button>
                            <label htmlFor="Name">Product Name</label>
                            <input value={editData.productName || ""} onChange={(e) => setEditData({...editData, productName: e.target.value})} />

                            <label htmlFor="type">Type</label>
                            <input value={editData.productType || ""} onChange={(e) => setEditData({...editData, productType: e.target.value})} />

                            <label htmlFor="purchasing-price">Purchasing Price</label>
                            <input value={editData.productPurchasingPrice ?? ""} onChange={(e) => setEditData({...editData, productPurchasingPrice: e.target.value})} />

                            <label htmlFor="selling-price">Selling Price</label>
                            <input value={editData.productSellingPrice ?? ""} onChange={(e) => setEditData({...editData, productSellingPrice: e.target.value})} />

                            <label htmlFor="quantity">Quantity</label>
                            <input value={editData.productQuantity ?? ""} onChange={(e) => setEditData({...editData, productQuantity: e.target.value})} />

                            <label htmlFor="color">Color</label>
                            <input value={editData.color || ""} onChange={(e) => setEditData({...editData, color: e.target.value})} />

                            {deleteError && <p style={{ color: "#E53935", fontSize: "14px" }}>{deleteError}</p>}

                            <div className={products.modelButton}>
                                <button type="submit"className={products.submit} disabled={isEditing}
                                        onClick={async () => {
                                        if (isEditing) return;
                                        setIsEditing(true);
                                        try {
                                            const res = await apiFetch(`${API_URL}/api/products/${editData.productId}`, {
                                                method: 'PUT',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify(editData)
                                            });
                                            const data = await res.json().catch(() => ({}));
                                            if (!res.ok) {
                                                throw new Error(data.message || 'Failed to edit data');
                                            }
                                            setSelectedProduct(null)
                                            await fetchProducts();
                                            toast.success('Product edited successfully');
                                        } catch (err) {
                                            toast.error(err.message);
                                        } finally {
                                            setIsEditing(false);
                                        }
                                        }}>
                                        {isEditing ? "Saving..." : "Edit"}</button>
                                <button type="button" className={products.delete}
                                onClick={()=>{
                                    setDeleteError("This product cannot be deleted because it has purchase or sales history.")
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

export default Products
