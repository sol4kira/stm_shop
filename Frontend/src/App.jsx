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
import { Routes, Route, Navigate } from "react-router-dom";
import styles from "./App.module.css";

const SIDEBAR_STORAGE_KEY = "stm.sidebarCollapsed";

function readInitialCollapsed() {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function App() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialCollapsed);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const isMobile = useMediaQuery("(max-width: 900px)");
  const menuButtonRef = useRef(null);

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
    const media = window.matchMedia("(max-width: 900px)");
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

  const sidebarIsCollapsed = isMobile ? false : sidebarCollapsed;
  const handleNavigate = () => {
    if (mobileNavOpen) {
      setMobileNavOpen(false);
    }
  };

  return (
    <div
      className={styles.shell}
      data-collapsed={sidebarIsCollapsed ? "true" : "false"}
    >
      <SideBar
        collapsed={sidebarIsCollapsed}
        onToggle={toggleSidebar}
        mobileOpen={mobileDrawerOpen}
        onCloseMobile={() => closeMobileNav(true)}
        onNavigate={handleNavigate}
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
          <MenuIcon size={20} strokeWidth={1.8} aria-hidden="true" />
          <span>Menu</span>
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
          <Route path="/Purchases" element={<Purchases />} />
          <Route path="/Products" element={<Products />} />
          <Route path="/Sales" element={<Sales />} />
          <Route path="/Customers" element={<Customers />} />
          <Route path="/Suppliers" element={<Suppliers />} />
          <Route path="/Credits" element={<Credits />} />
          <Route path="/credits/customer" element={<CustomerCredits />} />
          <Route path="/credits/supplier" element={<SupplierCredits />} />
          <Route path="/Report" element={<Report />} />
        </Routes>
      </main>
    </div>
  );
}

export default App;
