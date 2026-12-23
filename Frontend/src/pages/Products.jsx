import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./product.module.css";
import { FaTimes } from "react-icons/fa";
import { Plus, RefreshCw } from "lucide-react";
import { API_URL } from "../../client";
import { requestJson } from "../api/request";
import { useAuth } from "../context/AuthContext";
import { useMutation } from "../hooks/useMutation";
import { useDialog } from "../hooks/useDialog";
import { formatMoney } from "../utils/money";
import { canManageProducts } from "../utils/navigation";
import { matchesSearch } from "../utils/search";
import { buildRestoreRequest } from "../utils/restoreRequest";
import {
  DEFAULT_UNIT,
  UNIT_OPTIONS,
  describeQuantityWithUnit,
  formatQuantityWithUnit,
  isValidQuantityForUnit,
  quantityStep,
  quantityValidationMessage,
  unitAbbreviation,
  unitDescription,
  unitName,
} from "../utils/units";
import toast from "react-hot-toast";

const EMPTY_FORM = {
  productName: "",
  productType: "",
  productPurchasingPrice: "",
  productSellingPrice: "",
  productUnit: DEFAULT_UNIT,
  productQuantity: "",
  productDescription: "",
  color: "",
};

function isArchived(item) {
  return item?.isActive !== undefined && Number(item.isActive) === 0;
}

function Products() {
  const { role } = useAuth();
  const canManage = canManageProducts(role);
  const [product, setProduct] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [editData, setEditData] = useState(null);
  const [showAddModel, setShowAddModel] = useState(false);
  const [newProduct, setNewProduct] = useState(EMPTY_FORM);
  const [confirmAction, setConfirmAction] = useState("");
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [readError, setReadError] = useState("");
  const readAbortRef = useRef(null);
  const formMutation = useMutation();
  const archiveMutation = useMutation();

  useEffect(() => {
    return () => readAbortRef.current?.abort();
  }, []);

  const fetchProducts = async (withArchived = includeArchived) => {
    readAbortRef.current?.abort();
    const controller = new AbortController();
    readAbortRef.current = controller;
    setLoading(true);
    setReadError("");
    try {
      const data = await requestJson(
        `${API_URL}/api/products${withArchived ? "?includeArchived=true" : ""}`,
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setProduct(Array.isArray(data) ? data : []);
      setLoaded(true);
    } catch (error) {
      if (error?.aborted || controller.signal.aborted) return;
      setReadError(
        "Could not load products. Check the connection, then press Refresh."
      );
      toast.error("Failed to load products");
    } finally {
      if (readAbortRef.current === controller) {
        readAbortRef.current = null;
        setLoading(false);
      }
    }
  };

  const toggleArchived = (event) => {
    const next = event.target.checked;
    setIncludeArchived(next);
    void fetchProducts(next);
  };

  const visibleProducts = useMemo(() => {
    const searchFields = (item) => [
      item.productName,
      item.productType,
      item.color,
      item.productDescription,
      ...(canManage ? [item.productPurchasingPrice] : []),
      item.productSellingPrice,
      item.productQuantity,
      item.productUnit,
      unitName(item.productUnit),
      item.productId,
    ];

    return [...product]
      .filter((item) => matchesSearch(searchTerm, searchFields(item)))
      .sort((a, b) => {
        if (sortBy === "selling-price") {
          return Number(a.productSellingPrice || 0) - Number(b.productSellingPrice || 0);
        }
        if (sortBy === "purchase-price" && canManage) {
          return (
            Number(a.productPurchasingPrice || 0) -
            Number(b.productPurchasingPrice || 0)
          );
        }
        if (sortBy === "quantity") {
          return Number(a.productQuantity || 0) - Number(b.productQuantity || 0);
        }
        return (a.productName || "").localeCompare(b.productName || "");
      });
  }, [product, searchTerm, sortBy, canManage]);

  const openEdit = (item) => {
    formMutation.reset();
    archiveMutation.reset();
    setConfirmAction("");
    const unit = item.productUnit || DEFAULT_UNIT;
    setSelectedProduct(item);
    setEditData({ ...item, productUnit: unit });
  };

  const closeEdit = () => {
    if (formMutation.pending || archiveMutation.pending) return;
    setSelectedProduct(null);
    setEditData(null);
    setConfirmAction("");
  };

  const closeAddModal = () => {
    if (formMutation.pending) return;
    setShowAddModel(false);
    setNewProduct(EMPTY_FORM);
  };
  const { dialogRef: addDialogRef, overlayHandlers: addOverlayHandlers } = useDialog(
    showAddModel,
    closeAddModal,
    formMutation.pending
  );

  const saveNew = async () => {
    if (!isValidQuantityForUnit(newProduct.productQuantity, newProduct.productUnit)) {
      formMutation.setError(quantityValidationMessage(newProduct.productUnit));
      return;
    }
    const result = await formMutation.run(`${API_URL}/api/products`, {
      method: "POST",
      body: newProduct,
      requestPrefix: "product-create",
    });
    if (!result.ok) return;
    setShowAddModel(false);
    setNewProduct(EMPTY_FORM);
    await fetchProducts();
    toast.success("Product added successfully");
  };

  const saveEdit = async () => {
    if (!isValidQuantityForUnit(editData.productQuantity, editData.productUnit)) {
      formMutation.setError(quantityValidationMessage(editData.productUnit));
      return;
    }
    const result = await formMutation.run(
      `${API_URL}/api/products/${editData.productId}`,
      {
        method: "PUT",
        body: editData,
        requestPrefix: "product-update",
      }
    );
    if (!result.ok) return;
    setSelectedProduct(null);
    setEditData(null);
    await fetchProducts();
    toast.success("Product updated successfully");
  };

  const archiveProduct = async () => {
    const result = await archiveMutation.run(
      `${API_URL}/api/products/${editData.productId}`,
      { method: "DELETE", requestPrefix: "product-archive" }
    );
    if (!result.ok) return;
    setConfirmAction("");
    setSelectedProduct(null);
    setEditData(null);
    await fetchProducts();
    toast.success("Product archived");
  };

  const restoreProduct = async () => {
    const result = await archiveMutation.run(
      `${API_URL}/api/products/${editData.productId}/restore`,
      buildRestoreRequest("product-restore")
    );
    if (!result.ok) return;
    setConfirmAction("");
    setSelectedProduct(null);
    setEditData(null);
    await fetchProducts();
    toast.success("Product restored");
  };

  const busy = formMutation.pending || archiveMutation.pending;
  const { dialogRef: editDialogRef, overlayHandlers: editOverlayHandlers } = useDialog(
    Boolean(selectedProduct && editData),
    closeEdit,
    busy
  );

  return (
    <div>
      <div className={styles.top}>
        <div>
          <h1 className={styles.title}>Products</h1>
        </div>
        <div className={styles.topActions}>
          {canManage && (
            <button
              type="button"
              className={styles.addButton}
              onClick={() => {
                formMutation.reset();
                setNewProduct(EMPTY_FORM);
                setShowAddModel(true);
              }}
            >
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
              <span>Add product</span>
            </button>
          )}
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => void fetchProducts()}
            disabled={loading}
            aria-busy={loading}
            aria-label="Refresh products"
            title="Refresh products"
          >
            <RefreshCw
              size={18}
              strokeWidth={1.8}
              aria-hidden="true"
              className={loading ? styles.spinning : undefined}
            />
          </button>
        </div>
      </div>

      <div className={styles.adjust}>
        <div className={styles.searchField}>
          <input
            type="text"
            placeholder="Search name, type, color, price..."
            className={styles.search}
            value={searchTerm}
            aria-label="Search products"
            onChange={(event) => setSearchTerm(event.target.value)}
          />
          <span className={styles.searchLabel} aria-hidden="true">
            Search products
          </span>
        </div>
        <select
          className={styles.filter}
          value={sortBy}
          aria-label="Sort products"
          onChange={(event) => setSortBy(event.target.value)}
        >
          <option value="name">Name</option>
          <option value="selling-price">Selling Price</option>
          {canManage && <option value="purchase-price">Purchase Price</option>}
          <option value="quantity">Quantity</option>
        </select>
        <label className={styles.checkLabel}>
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={toggleArchived}
          />
          Include archived
        </label>
      </div>

      {readError && (
        <p className={styles.errorBanner} role="alert">
          {readError}
        </p>
      )}

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead className={styles.header}>
            <tr>
              <th className={styles.names}>Name</th>
              {canManage && <th className={styles.names}>Purchasing Price</th>}
              <th className={styles.names}>Selling Price</th>
              <th className={styles.names}>Quantity</th>
              <th className={styles.names}>Unit</th>
              <th className={styles.names}>Color</th>
              <th className={styles.names}>Product Type</th>
              <th className={styles.names}>Description</th>
            </tr>
          </thead>
          <tbody className={styles.body}>
            {visibleProducts.map((item) => (
              <tr key={item.productId} className={styles.row}>
                <td className={styles.att}>
                  {canManage ? (
                    <button
                      type="button"
                      className={styles.rowButton}
                      onClick={() => openEdit(item)}
                    >
                      {item.productName}
                    </button>
                  ) : (
                    <span>{item.productName}</span>
                  )}
                  {isArchived(item) && <span className={styles.badge}>Archived</span>}
                </td>
                {canManage && (
                  <td className={styles.att}>
                    {formatMoney(item.productPurchasingPrice)}
                  </td>
                )}
                <td className={styles.att}>{formatMoney(item.productSellingPrice)}</td>
                <td
                  className={styles.att}
                  title={describeQuantityWithUnit(item.productQuantity, item.productUnit)}
                  aria-label={describeQuantityWithUnit(item.productQuantity, item.productUnit)}
                >
                  {formatQuantityWithUnit(item.productQuantity, item.productUnit)}
                </td>
                <td
                  className={styles.att}
                  title={unitDescription(item.productUnit) || undefined}
                  aria-label={unitDescription(item.productUnit) || undefined}
                >
                  {unitAbbreviation(item.productUnit) || "—"}
                </td>
                <td className={styles.att}>{item.color}</td>
                <td className={styles.att}>{item.productType}</td>
                <td className={styles.att}>{item.productDescription}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!loading && loaded && product.length === 0 && (
        <p className={styles.emptyState}>No products found.</p>
      )}
      {!loading && loaded && product.length > 0 && visibleProducts.length === 0 && (
        <p className={styles.emptyState}>No products match your search.</p>
      )}
      {!loaded && !loading && (
        <p className={styles.emptyState}>Click Refresh to load products.</p>
      )}

      {showAddModel && (
        <div className={styles.overlay} {...addOverlayHandlers}>
          <div
            ref={addDialogRef}
            className={styles.model}
            role="dialog"
            aria-modal="true"
            aria-label="Add product"
            aria-busy={formMutation.pending}
          >
            <button
              type="button"
              onClick={closeAddModal}
              className={styles.closeBtn}
              disabled={formMutation.pending}
              aria-label="Close"
            >
              <FaTimes />
            </button>

            <label htmlFor="new-product-name">Product Name</label>
            <input
              id="new-product-name"
              value={newProduct.productName}
              onChange={(event) =>
                setNewProduct({ ...newProduct, productName: event.target.value })
              }
            />

            <label htmlFor="new-product-type">Type</label>
            <input
              id="new-product-type"
              value={newProduct.productType}
              onChange={(event) =>
                setNewProduct({ ...newProduct, productType: event.target.value })
              }
            />

            <label htmlFor="new-product-purchasing-price">Purchasing Price</label>
            <input
              id="new-product-purchasing-price"
              type="number"
              min="0"
              step="0.01"
              value={newProduct.productPurchasingPrice}
              onChange={(event) =>
                setNewProduct({
                  ...newProduct,
                  productPurchasingPrice: event.target.value,
                })
              }
            />

            <label htmlFor="new-product-selling-price">Selling Price</label>
            <input
              id="new-product-selling-price"
              type="number"
              min="0"
              step="0.01"
              value={newProduct.productSellingPrice}
              onChange={(event) =>
                setNewProduct({
                  ...newProduct,
                  productSellingPrice: event.target.value,
                })
              }
            />

            <label htmlFor="new-product-unit">Unit</label>
            <select
              id="new-product-unit"
              value={newProduct.productUnit}
              title={unitDescription(newProduct.productUnit) || undefined}
              aria-describedby="new-product-quantity-hint"
              onChange={(event) =>
                setNewProduct({ ...newProduct, productUnit: event.target.value })
              }
            >
              {UNIT_OPTIONS.map((option) => (
                <option key={option.code} value={option.code} title={option.title}>
                  {option.label}
                </option>
              ))}
            </select>

            <label htmlFor="new-product-quantity">Quantity</label>
            <input
              id="new-product-quantity"
              type="number"
              min="0"
              step={quantityStep(newProduct.productUnit)}
              value={newProduct.productQuantity}
              aria-describedby="new-product-quantity-hint"
              onChange={(event) =>
                setNewProduct({ ...newProduct, productQuantity: event.target.value })
              }
            />
            <p id="new-product-quantity-hint" className={styles.fieldHint}>
              {quantityValidationMessage(newProduct.productUnit)}
            </p>

            <label htmlFor="new-product-color">Color</label>
            <input
              id="new-product-color"
              value={newProduct.color}
              onChange={(event) =>
                setNewProduct({ ...newProduct, color: event.target.value })
              }
            />

            <label htmlFor="new-product-description">Product Description</label>
            <textarea
              id="new-product-description"
              value={newProduct.productDescription}
              onChange={(event) =>
                setNewProduct({
                  ...newProduct,
                  productDescription: event.target.value,
                })
              }
            />

            {formMutation.error && (
              <p className={styles.errorBanner} role="alert">
                {formMutation.error}
              </p>
            )}

            <button
              type="button"
              className={styles.submit}
              disabled={formMutation.pending}
              onClick={() => void saveNew()}
            >
              {formMutation.pending ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      )}

      {selectedProduct && editData && (
        <div className={styles.overlay} {...editOverlayHandlers}>
          <div
            ref={editDialogRef}
            className={styles.model}
            role="dialog"
            aria-modal="true"
            aria-label="Product details"
            aria-busy={busy}
          >
            <button
              type="button"
              onClick={closeEdit}
              className={styles.closeBtn}
              disabled={busy}
              aria-label="Close"
            >
              <FaTimes />
            </button>

            <label htmlFor="edit-product-id">Product ID</label>
            <input id="edit-product-id" value={editData.productId} disabled />

            <label htmlFor="edit-product-name">Product Name</label>
            <input
              id="edit-product-name"
              value={editData.productName || ""}
              disabled={isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({ ...editData, productName: event.target.value })
              }
            />

            <label htmlFor="edit-product-type">Type</label>
            <input
              id="edit-product-type"
              value={editData.productType || ""}
              disabled={isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({ ...editData, productType: event.target.value })
              }
            />

            <label htmlFor="edit-product-purchasing-price">Purchasing Price</label>
            <input
              id="edit-product-purchasing-price"
              type="number"
              min="0"
              step="0.01"
              value={editData.productPurchasingPrice ?? ""}
              disabled={isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({
                  ...editData,
                  productPurchasingPrice: event.target.value,
                })
              }
            />

            <label htmlFor="edit-product-selling-price">Selling Price</label>
            <input
              id="edit-product-selling-price"
              type="number"
              min="0"
              step="0.01"
              value={editData.productSellingPrice ?? ""}
              disabled={isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({
                  ...editData,
                  productSellingPrice: event.target.value,
                })
              }
            />

            <label htmlFor="edit-product-unit">Unit</label>
            <select
              id="edit-product-unit"
              value={editData.productUnit || DEFAULT_UNIT}
              title={unitDescription(editData.productUnit || DEFAULT_UNIT) || undefined}
              disabled={isArchived(editData) || busy || editData.unitLocked}
              aria-describedby="edit-product-quantity-hint"
              onChange={(event) =>
                setEditData({ ...editData, productUnit: event.target.value })
              }
            >
              {UNIT_OPTIONS.map((option) => (
                <option key={option.code} value={option.code} title={option.title}>
                  {option.label}
                </option>
              ))}
            </select>

            <label htmlFor="edit-product-quantity">Quantity</label>
            <input
              id="edit-product-quantity"
              type="number"
              min="0"
              step={quantityStep(editData.productUnit || DEFAULT_UNIT)}
              value={editData.productQuantity ?? ""}
              disabled={isArchived(editData) || busy}
              aria-describedby="edit-product-quantity-hint"
              onChange={(event) =>
                setEditData({ ...editData, productQuantity: event.target.value })
              }
            />
            <p id="edit-product-quantity-hint" className={styles.fieldHint}>
              {editData.unitLocked
                ? `Unit is locked because this product already has purchase or sale history. Quantity stays in ${unitName(editData.productUnit)}.`
                : quantityValidationMessage(editData.productUnit || DEFAULT_UNIT)}
            </p>

            <label htmlFor="edit-product-color">Color</label>
            <input
              id="edit-product-color"
              value={editData.color || ""}
              disabled={isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({ ...editData, color: event.target.value })
              }
            />

            <label htmlFor="edit-product-description">Product Description</label>
            <textarea
              id="edit-product-description"
              value={editData.productDescription || ""}
              disabled={isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({
                  ...editData,
                  productDescription: event.target.value,
                })
              }
            />

            {isArchived(editData) && (
              <p className={styles.errorText}>
                This product is archived. Restore it before editing.
              </p>
            )}
            {formMutation.error && (
              <p className={styles.errorBanner} role="alert">
                {formMutation.error}
              </p>
            )}
            {archiveMutation.error && (
              <p className={styles.errorBanner} role="alert">
                {archiveMutation.error}
              </p>
            )}

            {confirmAction ? (
              <div className={styles.modelButton}>
                <button
                  type="button"
                  className={styles.submit}
                  disabled={archiveMutation.pending}
                  onClick={() =>
                    void (confirmAction === "archive"
                      ? archiveProduct()
                      : restoreProduct())
                  }
                >
                  {archiveMutation.pending
                    ? "Working..."
                    : confirmAction === "archive"
                      ? "Confirm archive"
                      : "Confirm restore"}
                </button>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={archiveMutation.pending}
                  onClick={() => setConfirmAction("")}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className={styles.modelButton}>
                {!isArchived(editData) && (
                  <>
                    <button
                      type="button"
                      className={styles.submit}
                      disabled={busy}
                      onClick={() => void saveEdit()}
                    >
                      {formMutation.pending ? "Saving..." : "Save changes"}
                    </button>
                    <button
                      type="button"
                      className={styles.delete}
                      disabled={busy}
                      onClick={() => setConfirmAction("archive")}
                    >
                      Archive
                    </button>
                  </>
                )}
                {isArchived(editData) && (
                  <button
                    type="button"
                    className={styles.submit}
                    disabled={busy}
                    onClick={() => setConfirmAction("restore")}
                  >
                    Restore
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default Products;
