import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import styles from "./product.module.css";
import { FaTimes } from "react-icons/fa";
import { Plus, RefreshCw } from "lucide-react";
import { API_URL } from "../../client";
import { requestJson } from "../api/request";
import { useAuth } from "../context/AuthContext";
import { useMutation } from "../hooks/useMutation";
import { useDialog } from "../hooks/useDialog";
import { matchesSearch } from "../utils/search";
import { buildRestoreRequest } from "../utils/restoreRequest";
import toast from "react-hot-toast";

const EMPTY_FORM = {
  customerName: "",
  customerPhoneNumber: "",
  customerTin: "",
  customerCompany: "",
};

function isArchived(item) {
  return item?.isActive !== undefined && Number(item.isActive) === 0;
}

function Customers() {
  const navigate = useNavigate();
  const { role } = useAuth();
  const canManage = role === "owner";
  const [customer, setCustomer] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [editData, setEditData] = useState(null);
  const [showAddModel, setShowAddModel] = useState(false);
  const [newCustomer, setNewCustomer] = useState(EMPTY_FORM);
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

  const fetchCustomer = async (withArchived = includeArchived) => {
    readAbortRef.current?.abort();
    const controller = new AbortController();
    readAbortRef.current = controller;
    setLoading(true);
    setReadError("");
    try {
      const data = await requestJson(
        `${API_URL}/api/customer${withArchived ? "?includeArchived=true" : ""}`,
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setCustomer(Array.isArray(data) ? data : []);
      setLoaded(true);
    } catch (error) {
      if (error?.aborted || controller.signal.aborted) return;
      setReadError(
        "Could not load customers. Check the connection, then press Refresh."
      );
      toast.error("Failed to load customers");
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
    void fetchCustomer(next);
  };

  const visibleCustomer = useMemo(() => {
    return [...customer]
      .filter((item) =>
        matchesSearch(searchTerm, [
          item.customerName,
          item.customerPhoneNumber,
          item.customerTin,
          item.customerCompany,
          item.customerId,
        ])
      )
      .sort((a, b) => {
        if (sortBy === "phone-number") {
          return String(a.customerPhoneNumber || "").localeCompare(
            String(b.customerPhoneNumber || "")
          );
        }
        return (a.customerName || "").localeCompare(b.customerName || "");
      });
  }, [customer, searchTerm, sortBy]);

  const openEdit = (item) => {
    if (Number(item.customerId) === 0) {
      toast("Walk-in Customer is a system record");
      return;
    }
    formMutation.reset();
    archiveMutation.reset();
    setConfirmAction("");
    setSelectedCustomer(item);
    setEditData(item);
  };

  const closeEdit = () => {
    if (formMutation.pending || archiveMutation.pending) return;
    setSelectedCustomer(null);
    setEditData(null);
    setConfirmAction("");
  };

  const closeAddModal = () => {
    if (formMutation.pending) return;
    setShowAddModel(false);
    setNewCustomer(EMPTY_FORM);
  };
  const { dialogRef: addDialogRef, overlayHandlers: addOverlayHandlers } = useDialog(
    showAddModel,
    closeAddModal,
    formMutation.pending
  );

  const saveNew = async () => {
    const result = await formMutation.run(`${API_URL}/api/customer`, {
      method: "POST",
      body: newCustomer,
      requestPrefix: "customer-create",
    });
    if (!result.ok) return;
    setShowAddModel(false);
    setNewCustomer(EMPTY_FORM);
    await fetchCustomer();
    toast.success("Customer added successfully");
  };

  const saveEdit = async () => {
    const result = await formMutation.run(
      `${API_URL}/api/customer/${editData.customerId}`,
      {
        method: "PUT",
        body: editData,
        requestPrefix: "customer-update",
      }
    );
    if (!result.ok) return;
    setSelectedCustomer(null);
    setEditData(null);
    await fetchCustomer();
    toast.success("Customer updated successfully");
  };

  const archiveCustomer = async () => {
    const result = await archiveMutation.run(
      `${API_URL}/api/customer/${editData.customerId}`,
      { method: "DELETE", requestPrefix: "customer-archive" }
    );
    if (!result.ok) return;
    setConfirmAction("");
    setSelectedCustomer(null);
    setEditData(null);
    await fetchCustomer();
    toast.success("Customer archived");
  };

  const restoreCustomer = async () => {
    const result = await archiveMutation.run(
      `${API_URL}/api/customer/${editData.customerId}/restore`,
      buildRestoreRequest("customer-restore")
    );
    if (!result.ok) return;
    setConfirmAction("");
    setSelectedCustomer(null);
    setEditData(null);
    await fetchCustomer();
    toast.success("Customer restored");
  };

  const busy = formMutation.pending || archiveMutation.pending;
  const { dialogRef: editDialogRef, overlayHandlers: editOverlayHandlers } = useDialog(
    Boolean(selectedCustomer && editData),
    closeEdit,
    busy
  );

  return (
    <div>
      <div className={styles.top}>
        <div>
          <h1 className={styles.title}>Customers</h1>
        </div>
        <div className={styles.topActions}>
          {canManage && (
            <button
              type="button"
              className={styles.addButton}
              onClick={() => {
                formMutation.reset();
                setNewCustomer(EMPTY_FORM);
                setShowAddModel(true);
              }}
            >
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
              <span>Add customer</span>
            </button>
          )}
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => void fetchCustomer()}
            disabled={loading}
            aria-busy={loading}
            aria-label="Refresh customers"
            title="Refresh customers"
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
            placeholder="Search name, phone, TIN, company, ID..."
            className={styles.search}
            value={searchTerm}
            aria-label="Search customers"
            onChange={(event) => setSearchTerm(event.target.value)}
          />
          <span className={styles.searchLabel} aria-hidden="true">
            Search customers
          </span>
        </div>
        <select
          className={styles.filter}
          value={sortBy}
          aria-label="Sort customers"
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
              <th className={styles.names}>TIN</th>
              <th className={styles.names}>Company represented</th>
            </tr>
          </thead>
          <tbody className={styles.body}>
            {visibleCustomer.map((item) => (
              <tr key={item.customerId} className={styles.row}>
                <td className={styles.att}>
                  <button
                    type="button"
                    className={styles.rowButton}
                    onClick={() => openEdit(item)}
                  >
                    {item.customerName}
                  </button>
                  {Number(item.customerId) === 0 && (
                    <span className={styles.badge}>System</span>
                  )}
                  {isArchived(item) && <span className={styles.badge}>Archived</span>}
                </td>
                <td className={styles.att}>{item.customerPhoneNumber}</td>
                <td className={styles.att}>{item.customerTin}</td>
                <td className={styles.att}>{item.customerCompany}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!loading && loaded && customer.length === 0 && (
        <p className={styles.emptyState}>No customers found.</p>
      )}
      {!loading && loaded && customer.length > 0 && visibleCustomer.length === 0 && (
        <p className={styles.emptyState}>No customers match your search.</p>
      )}
      {!loaded && !loading && (
        <p className={styles.emptyState}>Click Refresh to load customers.</p>
      )}

      {showAddModel && (
        <div className={styles.overlay} {...addOverlayHandlers}>
          <div
            ref={addDialogRef}
            className={styles.model}
            role="dialog"
            aria-modal="true"
            aria-label="Add customer"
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

            <label htmlFor="new-customer-name">Customer Name</label>
            <input
              id="new-customer-name"
              value={newCustomer.customerName}
              onChange={(event) =>
                setNewCustomer({ ...newCustomer, customerName: event.target.value })
              }
            />

            <label htmlFor="new-customer-phone">Phone Number</label>
            <input
              id="new-customer-phone"
              type="tel"
              value={newCustomer.customerPhoneNumber}
              onChange={(event) =>
                setNewCustomer({
                  ...newCustomer,
                  customerPhoneNumber: event.target.value,
                })
              }
            />

            <label htmlFor="new-customer-tin">TIN</label>
            <input
              id="new-customer-tin"
              maxLength={64}
              value={newCustomer.customerTin}
              onChange={(event) =>
                setNewCustomer({ ...newCustomer, customerTin: event.target.value })
              }
            />

            <label htmlFor="new-customer-company">Company represented</label>
            <input
              id="new-customer-company"
              maxLength={120}
              value={newCustomer.customerCompany}
              onChange={(event) =>
                setNewCustomer({
                  ...newCustomer,
                  customerCompany: event.target.value,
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

      {selectedCustomer && editData && (
        <div className={styles.overlay} {...editOverlayHandlers}>
          <div
            ref={editDialogRef}
            className={styles.model}
            role="dialog"
            aria-modal="true"
            aria-label="Customer details"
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

            <label htmlFor="edit-customer-id">Customer ID</label>
            <input id="edit-customer-id" value={editData.customerId} disabled />

            <label htmlFor="edit-customer-name">Customer Name</label>
            <input
              id="edit-customer-name"
              value={editData.customerName || ""}
              disabled={!canManage || isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({ ...editData, customerName: event.target.value })
              }
            />

            <label htmlFor="edit-customer-phone">Phone Number</label>
            <input
              id="edit-customer-phone"
              type="tel"
              value={editData.customerPhoneNumber || ""}
              disabled={!canManage || isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({
                  ...editData,
                  customerPhoneNumber: event.target.value,
                })
              }
            />

            <label htmlFor="edit-customer-tin">TIN</label>
            <input
              id="edit-customer-tin"
              maxLength={64}
              value={editData.customerTin || ""}
              disabled={!canManage || isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({ ...editData, customerTin: event.target.value })
              }
            />

            <label htmlFor="edit-customer-company">Company represented</label>
            <input
              id="edit-customer-company"
              maxLength={120}
              value={editData.customerCompany || ""}
              disabled={!canManage || isArchived(editData) || busy}
              onChange={(event) =>
                setEditData({
                  ...editData,
                  customerCompany: event.target.value,
                })
              }
            />

            {!canManage && (
              <p className={styles.fieldHint}>
                View only — the owner manages customer details.
              </p>
            )}

            {canManage && isArchived(editData) && (
              <p className={styles.errorText}>
                This customer is archived. Restore it before editing.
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

            <div className={styles.modelButton}>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={busy}
                onClick={() =>
                  navigate(`/credits/customer?partyId=${editData.customerId}`)
                }
              >
                Outstanding credits
              </button>
            </div>

            {canManage && (
              confirmAction ? (
                <div className={styles.modelButton}>
                  <button
                    type="button"
                    className={styles.submit}
                    disabled={archiveMutation.pending}
                    onClick={() =>
                      void (confirmAction === "archive"
                        ? archiveCustomer()
                        : restoreCustomer())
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
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default Customers;
