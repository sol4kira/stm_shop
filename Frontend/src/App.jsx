import { useCallback, useEffect, useRef, useState } from "react";
import { useMediaQuery } from "@mantine/hooks";
import { Menu as MenuIcon } from "lucide-react";
import SideBar from "./components/SideBar";
import Dashboard from "./pages/Dashboard";
import Purchases from "./pages/Purchases";
import Products from "./pages/Products";
import Sales from "./pages/Sales";
import Customers from "./pages/Customers";
import Suppliers from "./pages/Suppliers";
import Report from "./pages/Report";
import CustomerCredits from "./pages/CustomerCredits";
import SupplierCredits from "./pages/SupplierCredits";
import Credits from "./pages/Credits";
import Settings from "./pages/Settings";
import Login, { AuthLoading } from "./pages/Login";
import { AuthProvider } from "./context/AuthContext";
import {
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { API_URL, apiFetch } from "../client";
import { requestJson } from "./api/request";
import {
  setCsrfToken,
  setUnauthorizedHandler,
} from "./utils/auth";
import styles from "./App.module.css";

const SIDEBAR_STORAGE_KEY = "stm.sidebarCollapsed";
const LOGIN_PATH = "/login";
const HOME_PATH = "/Dashboard";

// Legacy sessions without a role default to the full owner interface.
function resolveRole(user) {
  return user?.role === "sales" ? "sales" : "owner";
}

function OwnerRoute({ role, children }) {
  return role === "owner" ? children : <Navigate replace to={HOME_PATH} />;
}

function readInitialCollapsed() {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function App() {
  const [authState, setAuthState] = useState({ status: "loading", user: null });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialCollapsed);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const isMobile = useMediaQuery("(max-width: 768px)");
  const menuButtonRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    let cancelled = false;

    setUnauthorizedHandler(() => {
      if (cancelled) return;
      setCsrfToken(null);
      setMobileNavOpen(false);
      setAuthState({ status: "unauthenticated", user: null });
    });

    const bootstrap = async () => {
      try {
        const user = await requestJson(`${API_URL}/api/auth/me`);
        if (cancelled) return;
        if (typeof user?.csrfToken !== "string") {
          setCsrfToken(null);
          setAuthState({ status: "unauthenticated", user: null });
          return;
        }
        setCsrfToken(user.csrfToken);
        setAuthState({ status: "authenticated", user });
      } catch {
        if (!cancelled) {
          setCsrfToken(null);
          setAuthState({ status: "unauthenticated", user: null });
        }
      }
    };

    bootstrap();

    return () => {
      cancelled = true;
      setUnauthorizedHandler(null);
    };
  }, []);

  const handleAuthenticated = useCallback(
    (user) => {
      setCsrfToken(user.csrfToken);
      setMobileNavOpen(false);
      setAuthState({ status: "authenticated", user });
      navigate(HOME_PATH, { replace: true });
    },
    [navigate]
  );

  const clearAuth = useCallback(() => {
    setCsrfToken(null);
    setMobileNavOpen(false);
    setAuthState({ status: "unauthenticated", user: null });
  }, []);

  const handleLock = useCallback(async () => {
    try {
      await apiFetch(`${API_URL}/api/auth/lock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
    } catch {
      // Even if the request fails, drop local access so the screen locks.
    } finally {
      clearAuth();
    }
  }, [clearAuth]);

  const closeMobileNav = useCallback((restoreFocus = false) => {
    setMobileNavOpen(false);

    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        menuButtonRef.current?.focus();
      });
    }
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors (private mode / quota).
      }
      return next;
    });
  };

  useEffect(() => {
    const media = window.matchMedia("(max-width: 768px)");
    const handleChange = (event) => {
      if (!event.matches) setMobileNavOpen(false);
    };
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, []);

  const mobileDrawerOpen = isMobile && mobileNavOpen;

  useEffect(() => {
    if (!mobileDrawerOpen) return undefined;

    const sidebar = document.getElementById("app-sidebar");
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const getFocusable = () =>
      Array.from(
        sidebar?.querySelectorAll(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter((element) => element.offsetParent !== null);

    getFocusable()[0]?.focus();

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        closeMobileNav(true);
        return;
      }

      if (event.key !== "Tab") return;

      const focusable = getFocusable();
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeInside = sidebar?.contains(document.activeElement);

      if (event.shiftKey && (document.activeElement === first || !activeInside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !activeInside)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileDrawerOpen, closeMobileNav]);

  // Keep the URL in sync with auth state: locked means /login, signed in
  // means the shell. Without this, the address bar can stay on the page you
  // locked from or on /login after a successful sign-in.
  useEffect(() => {
    if (authState.status !== "unauthenticated") return;
    if (location.pathname === LOGIN_PATH) return;

    navigate(LOGIN_PATH, { replace: true });
  }, [authState.status, location.pathname, navigate]);

  useEffect(() => {
    if (authState.status !== "authenticated") return;
    if (location.pathname !== LOGIN_PATH && location.pathname !== "/") return;

    navigate(HOME_PATH, { replace: true });
  }, [authState.status, location.pathname, navigate]);

  const sidebarIsCollapsed = isMobile ? false : sidebarCollapsed;
  const role = resolveRole(authState.user);
  const handleNavigate = () => {
    if (mobileNavOpen) {
      setMobileNavOpen(false);
    }
  };

  if (authState.status === "loading") {
    return <AuthLoading />;
  }

  if (authState.status === "unauthenticated") {
    return <Login onAuthenticated={handleAuthenticated} />;
  }

  return (
    <AuthProvider user={authState.user}>
      <div
        className={styles.shell}
        data-collapsed={sidebarIsCollapsed ? "true" : "false"}
      >
        <SideBar
          role={role}
          collapsed={sidebarIsCollapsed}
          onToggle={toggleSidebar}
          mobileOpen={mobileDrawerOpen}
          onCloseMobile={() => closeMobileNav(true)}
          onNavigate={handleNavigate}
          onLock={handleLock}
        />

        <header className={styles.mobileHeader}>
          <button
            ref={menuButtonRef}
            type="button"
            className={styles.mobileMenuButton}
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation"
            aria-expanded={mobileDrawerOpen}
            aria-controls="app-sidebar"
          >
            <MenuIcon size={22} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <span className={styles.mobileBrand}>STM Shop</span>
        </header>

        {mobileDrawerOpen && (
          <button
            type="button"
            className={styles.backdrop}
            onClick={() => closeMobileNav(true)}
            aria-label="Close navigation"
            tabIndex={-1}
          />
        )}

        <main className={styles.main}>
          <Routes>
            <Route path="/" element={<Navigate replace to="/Dashboard" />} />
            <Route path="/Dashboard" element={<Dashboard />} />
            <Route
              path="/Purchases"
              element={
                <OwnerRoute role={role}>
                  <Purchases />
                </OwnerRoute>
              }
            />
            <Route path="/Products" element={<Products />} />
            <Route path="/Sales" element={<Sales />} />
            <Route path="/Customers" element={<Customers />} />
            <Route
              path="/Suppliers"
              element={
                <OwnerRoute role={role}>
                  <Suppliers />
                </OwnerRoute>
              }
            />
            <Route path="/Credits" element={<Credits />} />
            <Route path="/credits/customer" element={<CustomerCredits />} />
            <Route
              path="/credits/supplier"
              element={
                <OwnerRoute role={role}>
                  <SupplierCredits />
                </OwnerRoute>
              }
            />
            <Route
              path="/Report"
              element={
                <OwnerRoute role={role}>
                  <Report />
                </OwnerRoute>
              }
            />
            <Route
              path="/Settings"
              element={
                <OwnerRoute role={role}>
                  <Settings />
                </OwnerRoute>
              }
            />
            <Route path="*" element={<Navigate replace to={HOME_PATH} />} />
          </Routes>
        </main>
      </div>
    </AuthProvider>
  );
}

export default App;
