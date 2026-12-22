import { useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { API_URL } from "../../client";
import { requestJson } from "../api/request";
import { setCsrfToken } from "../utils/auth";
import styles from "./login.module.css";

function BrandHeader({ subtitle }) {
  return (
    <div className={styles.header}>
      <span className={styles.brandMark} aria-hidden="true">
        S
      </span>
      <p className={styles.eyebrow}>STM Shop</p>
      <h1 className={styles.title}>Shop sign in</h1>
      <p className={styles.subtitle}>{subtitle}</p>
    </div>
  );
}

export function AuthLoading() {
  return (
    <div className={styles.screen}>
      <div className={styles.card} role="status" aria-live="polite">
        <BrandHeader subtitle="Checking your session..." />
        <div className={styles.loadingRow}>
          <span className={styles.spinner} aria-hidden="true" />
          <span>Loading</span>
        </div>
      </div>
    </div>
  );
}

function Login({ onAuthenticated }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    // Ref guard blocks a second submit in the same tick before the disabled
    // state has a chance to apply.
    if (submittingRef.current) return;
    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      setError("Enter your username and password.");
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError("");

    try {
      const data = await requestJson(`${API_URL}/api/auth/login`, {
        method: "POST",
        body: { username: trimmedUsername, password },
      });

      if (typeof data?.csrfToken !== "string") {
        setError("Unable to sign in right now. Please try again.");
        return;
      }

      setCsrfToken(data.csrfToken);
      onAuthenticated({
        shopkeeperId: data.shopkeeperId,
        username: data.username,
        role: data.role,
        csrfToken: data.csrfToken,
      });
    } catch (err) {
      if (err?.status === 429) {
        setError("Too many attempts. Please wait a few minutes and try again.");
      } else if (err?.status === 400 || err?.status === 401) {
        setError("Invalid username or password.");
      } else if (err?.timedOut) {
        setError("The sign-in request timed out. Please try again.");
      } else if (err?.status) {
        setError("Unable to sign in right now. Please try again.");
      } else {
        setError("Unable to reach the server. Check your connection and try again.");
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.screen}>
      <div className={styles.card}>
        <BrandHeader subtitle="Sign in to manage the shop." />

        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="login-username">
              Username
            </label>
            <input
              id="login-username"
              className={styles.input}
              type="text"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck="false"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              disabled={submitting}
              aria-invalid={error ? "true" : undefined}
              required
            />
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="login-password">
              Password
            </label>
            <div className={styles.inputWrap}>
              <input
                id="login-password"
                className={`${styles.input} ${styles.passwordInput}`}
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
                aria-invalid={error ? "true" : undefined}
                required
              />
              <button
                type="button"
                className={styles.toggle}
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                disabled={submitting}
              >
                {showPassword ? (
                  <EyeOff size={18} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <Eye size={18} strokeWidth={1.8} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            className={styles.submit}
            disabled={submitting}
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <p className={styles.hint}>
          Use the shop account. Lock the shop from the sidebar when you step
          away.
        </p>
      </div>
    </div>
  );
}

export default Login;
