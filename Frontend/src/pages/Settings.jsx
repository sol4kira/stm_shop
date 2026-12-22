import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import { API_URL } from "../../client";
import { requestJson } from "../api/request";
import { useAuth } from "../context/AuthContext";
import { useMutation } from "../hooks/useMutation";
import { formatDebtLimitForInput, parseDebtLimit } from "../utils/settings";
import styles from "./product.module.css";

function Settings() {
  const { role } = useAuth();
  const isOwner = role === "owner";
  const [limit, setLimit] = useState("");
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [readError, setReadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const { pending, error, run, reset } = useMutation();

  useEffect(() => {
    if (!isOwner) return undefined;
    const controller = new AbortController();

    requestJson(`${API_URL}/api/settings`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setLimit(formatDebtLimitForInput(data?.maxCustomerDebt));
        setTouched(false);
        setReadError("");
        setLoaded(true);
        reset();
      })
      .catch((err) => {
        if (err?.aborted || controller.signal.aborted) return;
        setLoaded(false);
        setReadError(
          "Could not load settings. Check the connection, then press Refresh."
        );
        toast.error("Failed to load settings");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [isOwner, reloadKey, reset]);

  const refresh = () => {
    setLoading(true);
    setReadError("");
    setReloadKey((key) => key + 1);
  };

  if (!isOwner) return null;

  const parsedLimit = parseDebtLimit(limit);
  const invalid = parsedLimit === null;
  const showInvalid = invalid && (touched || loaded);

  const handleSave = async (event) => {
    event.preventDefault();
    if (invalid || pending) return;
    const result = await run(`${API_URL}/api/settings`, {
      method: "PUT",
      body: { maxCustomerDebt: parsedLimit },
      requestPrefix: "settings",
    });
    if (!result.ok) {
      if (!result.aborted && !result.skipped) {
        toast.error(result.error || "Failed to save settings");
      }
      return;
    }
    setLimit(formatDebtLimitForInput(result.data?.maxCustomerDebt ?? parsedLimit));
    setTouched(false);
    setLoaded(true);
    toast.success("Settings saved");
  };

  return (
    <div>
      <div className={styles.top}>
        <div>
          <h1 className={styles.title}>Settings</h1>
        </div>
        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.iconButton}
            onClick={refresh}
            disabled={loading}
            aria-busy={loading}
            aria-label="Refresh settings"
            title="Refresh settings"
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

      {readError && (
        <p className={styles.errorBanner} role="alert">
          {readError}
        </p>
      )}
      {error && (
        <p className={styles.errorBanner} role="alert">
          {error}
        </p>
      )}

      <form
        className={styles.modelForm}
        onSubmit={handleSave}
        noValidate
        style={{ maxWidth: "420px" }}
      >
        <label htmlFor="max-customer-debt">
          Maximum customer outstanding debt (ETB)
        </label>
        <input
          id="max-customer-debt"
          className={styles.proName}
          type="number"
          min="0"
          step="0.01"
          inputMode="decimal"
          value={limit}
          onChange={(event) => {
            setLimit(event.target.value);
            setTouched(true);
          }}
          disabled={pending}
          aria-invalid={showInvalid || undefined}
          aria-describedby={
            showInvalid ? "max-customer-debt-error" : "max-customer-debt-hint"
          }
        />
        <p id="max-customer-debt-hint" className={styles.fieldHint}>
          Credit sales are blocked when a customer&apos;s outstanding debt is
          above this amount. Cash and mobile payments are never blocked.
        </p>
        {showInvalid && (
          <span
            id="max-customer-debt-error"
            className={styles.errorText}
            role="alert"
          >
            Enter a non-negative amount with up to 2 decimals.
          </span>
        )}
        <div className={styles.topActions} style={{ marginLeft: 0 }}>
          <button
            type="submit"
            className={styles.submit}
            disabled={pending || invalid || !loaded}
          >
            {pending ? "Saving..." : "Save settings"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default Settings;
