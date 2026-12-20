import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./product.module.css";
import { FaTimes } from "react-icons/fa";
import { Plus, RefreshCw } from "lucide-react";
import { API_URL } from "../../client";
import { requestJson } from "../api/request";
import { useMutation } from "../hooks/useMutation";
import { useDialog } from "../hooks/useDialog";
import { matchesSearch } from "../utils/search";
import { buildRestoreRequest } from "../utils/restoreRequest";
import toast from "react-hot-toast";

const EMPTY_FORM = { supplierName: "", supplierPhoneNumber: "" };

function isArchived(item) {
  return item?.isActive !== undefined && Number(item.isActive) === 0;
}

function Suppliers() {
  const [supplier, setSupplier] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [editData, setEditData] = useState(null);
  const [showAddModel, setShowAddModel] = useState(false);
  const [newSupplier, setNewSupplier] = useState(EMPTY_FORM);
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

  const fetchSupplier = async (withArchived = includeArchived) => {
    readAbortRef.current?.abort();
    const controller = new AbortController();
    readAbortRef.current = controller;
    setLoading(true);
    setReadError("");
    try {
      const data = await requestJson(
        `${API_URL}/api/supplier${withArchived ? "?includeArchived=true" : ""}`,
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setSupplier(Array.isArray(data) ? data : []);
      setLoaded(true);
    } catch (error) {
      if (error?.aborted || controller.signal.aborted) return;
      setReadError(
        "Could not load suppliers. Check the connection, then press Refresh."
      );
      toast.error("Failed to load suppliers");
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
    void fetchSupplier(next);
  };

  const visibleSupplier = useMemo(() => {
    return [...supplier]
      .filter((item) =>
        matchesSearch(searchTerm, [
          item.supplierName,
          item.supplierPhoneNumber,
          item.supplierId,
        ])
      )
      .sort((a, b) => {
        if (sortBy === "phone-number") {
          return String(a.supplierPhoneNumber || "").localeCompare(
            String(b.supplierPhoneNumber || "")
          );
        }
        return (a.supplierName || "").localeCompare(b.supplierName || "");
      });
  }, [supplier, searchTerm, sortBy]);

  const openEdit = (item) => {
    formMutation.reset();
    archiveMutation.reset();
    setConfirmAction("");
    setSelectedSupplier(item);
    setEditData(item);
  };

  const closeEdit = () => {
    if (formMutation.pending || archiveMutation.pending) return;
    setSelectedSupplier(null);
    setEditData(null);
    setConfirmAction("");
  };

  const closeAddModal = () => {
    if (formMutation.pending) return;
    setShowAddModel(false);
    setNewSupplier(EMPTY_FORM);
  };
  const { dialogRef: addDialogRef, overlayHandlers: addOverlayHandlers } = useDialog(
    showAddModel,
    closeAddModal,
    formMutation.pending
  );

  const saveNew = async () => {
    const result = await formMutation.run(`${API_URL}/api/supplier`, {
      method: "POST",
      body: newSupplier,
      requestPrefix: "supplier-create",
    });
    if (!result.ok) return;
    setShowAddModel(false);
    setNewSupplier(EMPTY_FORM);
    await fetchSupplier();
    toast.success("Supplier added successfully");
  };

  const saveEdit = async () => {
    const result = await formMutation.run(
      `${API_URL}/api/supplier/${editData.supplierId}`,
      {
        method: "PUT",
        body: editData,
        requestPrefix: "supplier-update",
      }
    );
    if (!result.ok) return;
    setSelectedSupplier(null);
    setEditData(null);
    await fetchSupplier();
    toast.success("Supplier updated successfully");
  };

  const archiveSupplier = async () => {
    const result = await archiveMutation.run(
      `${API_URL}/api/supplier/${editData.supplierId}`,
      { method: "DELETE", requestPrefix: "supplier-archive" }
    );
    if (!result.ok) return;
    setConfirmAction("");
    setSelectedSupplier(null);
    setEditData(null);
    await fetchSupplier();
    toast.success("Supplier archived");
  };

  const restoreSupplier = async () => {
    const result = await archiveMutation.run(
      `${API_URL}/api/supplier/${editData.supplierId}/restore`,
      buildRestoreRequest("supplier-restore")
    );
    if (!result.ok) return;
    setConfirmAction("");
    setSelectedSupplier(null);
    setEditData(null);
    await fetchSupplier();
    toast.success("Supplier restored");
  };

  const busy = formMutation.pending || archiveMutation.pending;
  const { dialogRef: editDialogRef, overlayHandlers: editOverlayHandlers } = useDialog(
    Boolean(selectedSupplier && editData),
    closeEdit,
    busy
  );

  return (
    <div>
      <div className={styles.top}>
        <div>
          <h1 className={styles.title}>Suppliers</h1>
        </div>
        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.addButton}
            onClick={() => {
              formMutation.reset();
              setNewSupplier(EMPTY_FORM);
              setShowAddModel(true);
            }}
          >
            <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
            <span>Add supplier</span>
          </button>
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => void fetchSupplier()}
            disabled={loading}
            aria-busy={loading}
            aria-label="Refresh suppliers"
            title="Refresh suppliers"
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
            placeholder="Search name, phone, ID..."
            className={styles.search}
            value={searchTerm}
            aria-label="Search suppliers"
            onChange={(event) => setSearchTerm(event.target.value)}
          />
          <span className={styles.searchLabel} aria-hidden="true">
            Search suppliers
          </span>
        </div>
        <select
          className={styles.filter}
          value={sortBy}
          aria-label="Sort suppliers"
          onChange={(event) => setSortBy(event.target.value)}
        >
          <option value="name">Name</option>
          <option value="phone-number">Phone number</option>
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
              <th className={styles.names}>Phone Number</th>
            </tr>
          </thead>
          <tbody className={styles.body}>
            {visibleSupplier.map((item) => (
              <tr key={item.supplierId} className={styles.row}>
                <td className={styles.att}>
                  <button
                    type="button"
                    className={styles.rowButton}
                    onClick={() => openEdit(item)}
                  >
                    {item.supplierName}
                  </button>
                  {isArchived(item) && <span className={styles.badge}>Archived</span>}
                </td>
                <td className={styles.att}>{item.supplierPhoneNumber}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!loading && loaded && supplier.length === 0 && (
        <p className={styles.emptyState}>No suppliers found.</p>
      )}
      {!loading && loaded && supplier.length > 0 && visibleSupplier.length === 0 && (
        <p className={styles.emptyState}>No suppliers match your search.</p>
      )}
      {!loaded && !loading && (
        <p className={styles.emptyState}>Click Refresh to load suppliers.</p>
      )}

      {showAddModel && (
        <div className={styles.overlay} {...addOverlayHandlers}>
          <div
            ref={addDialogRef}
            className={styles.model}
            role="dialog"
            aria-modal="true"
            aria-label="Add supplier"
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

            <label htmlFor="new-supplier-name">Supplier Name</label>
            <input
              id="new-supplier-name"
              value={newSupplier.supplierName}
              onChange={(event) =>
                setNewSupplier({ ...newSupplier, supplierName: event.target.value })
              }
            />

            <label htmlFor="new-supplier-phone">Phone Number</label>
            <input
              id="new-supplier-phone"
              type="tel"
              value={newSupplier.supplierPhoneNumber}
              onChange={(event) =>
                setNewSupplier({
                  ...newSupplier,
                  supplierPhoneNumber: event.target.value,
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

      {selectedSupplier && editData && (
        <div className={styles.overlay} {...editOverlayHandlers}>
          <div
            ref={editDialogRef}
            className={styles.model}
            role="dialog"
            aria-modal="true"
            aria-label="Supplier details"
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

            <label htmlFor="edit-supplier-id">Supplier ID</label>
            <input id="edit-supplier-id" value={editData.supplierId} disabled />

            <label htmlFor="edit-supplier-name">Supplier Name</label>
            <input
              id="edit-supplier-name"
              value={editData.supplierName || ""}
              disabled={isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({ ...editData, supplierName: event.target.value })
              }
            />

            <label htmlFor="edit-supplier-phone">Phone Number</label>
            <input
              id="edit-supplier-phone"
              type="tel"
              value={editData.supplierPhoneNumber || ""}
              disabled={isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({
                  ...editData,
                  supplierPhoneNumber: event.target.value,
                })
              }
            />

            {isArchived(editData) && (
              <p className={styles.errorText}>
                This supplier is archived. Restore it before editing.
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
                      ? archiveSupplier()
                      : restoreSupplier())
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

export default Suppliers;
