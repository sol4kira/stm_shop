import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Menu, Tooltip } from "@mantine/core";
import {
  BadgeDollarSign,
  BarChart3,
  ChevronDown,
  CreditCard,
  HandCoins,
  LayoutDashboard,
  Lock as LockIcon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Settings as SettingsIcon,
  ShoppingCart,
  Truck,
  Users,
  X,
} from "lucide-react";
import { getNavGroups } from "../utils/navigation";
import styles from "./sideBar.module.css";

const ICONS = {
  dashboard: LayoutDashboard,
  products: Package,
  purchases: ShoppingCart,
  sales: BadgeDollarSign,
  customers: Users,
  suppliers: Truck,
  customerCredits: HandCoins,
  supplierCredits: Receipt,
  report: BarChart3,
  settings: SettingsIcon,
};

const ICON_PROPS = { size: 20, strokeWidth: 1.75, "aria-hidden": true };

function normalizePath(value) {
  const trimmed = value.replace(/\/+$/, "").toLowerCase();
  return trimmed || "/";
}

function isWithinPath(pathname, base) {
  const path = normalizePath(pathname);
  const root = normalizePath(base);
  return path === root || path.startsWith(`${root}/`);
}

function SidebarTooltip({ enabled, label, children }) {
  return (
    <Tooltip
      label={label}
      position="right"
      offset={12}
      openDelay={120}
      events={{ hover: true, focus: true, touch: false }}
      disabled={!enabled}
      withinPortal
      classNames={{ tooltip: styles.tooltip }}
    >
      {children}
    </Tooltip>
  );
}

function NavItemLink({ item, collapsed, onNavigate }) {
  const Icon = ICONS[item.iconKey] || LayoutDashboard;
  const link = (
    <NavLink
      to={item.to}
      end
      onClick={onNavigate}
      className={({ isActive }) =>
        isActive ? `${styles.link} ${styles.active}` : styles.link
      }
      aria-label={collapsed ? item.label : undefined}
    >
      <span className={styles.icon}>
        <Icon {...ICON_PROPS} />
      </span>
      <span className={styles.label}>{item.label}</span>
    </NavLink>
  );

  if (!collapsed) return link;

  // Mantine Tooltip clones its child and merges className with clsx, which
  // drops NavLink's className callback. Tooltip the wrapper instead so the
  // NavLink keeps its own route-driven classes.
  return (
    <SidebarTooltip enabled label={item.label}>
      <span className={styles.linkWrap}>{link}</span>
    </SidebarTooltip>
  );
}

function SideBar({
  role = "owner",
  collapsed = false,
  onToggle,
  mobileOpen = false,
  onCloseMobile,
  onNavigate,
  onLock,
}) {
  const navGroups = getNavGroups(role);
  const [locking, setLocking] = useState(false);
  const { pathname, key: locationKey } = useLocation();
  const routeKey = `${locationKey}:${pathname}`;

  // Credits start collapsed on a fresh load. Manual toggles are scoped to the
  // current history entry, so navigating into a credits route derives an open
  // group without an effect, and returning to a credits route never leaves the
  // active child hidden. The collapsed flyout closes on any route change the
  // same way.
  const [creditGroup, setCreditGroup] = useState(null);
  const [creditMenu, setCreditMenu] = useState(null);

  const isCreditsActive = isWithinPath(pathname, "/credits");
  const isCreditItemActive = (to) => isWithinPath(pathname, to);
  const openCredit =
    creditGroup?.routeKey === routeKey ? creditGroup.open : isCreditsActive;
  const creditMenuOpen =
    creditMenu?.routeKey === routeKey ? creditMenu.open : false;

  const setCreditMenuOpen = (nextOpen) => {
    setCreditMenu({ routeKey, open: Boolean(nextOpen) });
  };

  const toggleCredit = () => {
    setCreditGroup({ routeKey, open: !openCredit });
  };

  const subLinkClass = ({ isActive }) =>
    isActive
      ? `${styles.link} ${styles.subLink} ${styles.active}`
      : `${styles.link} ${styles.subLink}`;

  const creditsBtnClass = [
    styles.link,
    styles.dropDown,
    isCreditsActive ? styles.activeParent : "",
  ]
    .filter(Boolean)
    .join(" ");

  const handleToggleSidebar = () => {
    setCreditMenuOpen(false);
    onToggle();
  };

  const handleLock = async () => {
    if (locking || typeof onLock !== "function") return;
    setLocking(true);
    try {
      await onLock();
    } finally {
      setLocking(false);
    }
  };

  const renderCredits = (creditItems) => {
    const creditLabel =
      creditItems.length > 1 ? "Credits — Customer & Supplier" : "Credits";
    return collapsed ? (
      <Menu
        opened={creditMenuOpen}
        onChange={setCreditMenuOpen}
        position="right-start"
        offset={12}
        withinPortal
        unstyled
      >
        <SidebarTooltip enabled={!creditMenuOpen} label={creditLabel}>
          <Menu.Target>
            <button
              type="button"
              className={creditsBtnClass}
              aria-label="Credits"
              aria-haspopup="menu"
            >
              <span className={styles.icon}>
                <CreditCard {...ICON_PROPS} />
              </span>
              <span className={styles.label}>Credits</span>
              <span className={styles.menuCue} aria-hidden="true">
                <ChevronDown size={12} strokeWidth={2.2} />
              </span>
            </button>
          </Menu.Target>
        </SidebarTooltip>
        <Menu.Dropdown className={styles.flyout} aria-label="Credits">
          <div className={styles.flyoutHeader} aria-hidden="true">
            Credits
          </div>
          <div className={styles.flyoutList} role="presentation">
            {creditItems.map((item) => {
              const Icon = ICONS[item.iconKey] || HandCoins;
              const active = isCreditItemActive(item.to);
              const itemClass = active
                ? `${styles.flyoutLink} ${styles.flyoutLinkActive}`
                : styles.flyoutLink;

              return (
                <Menu.Item
                  key={item.to}
                  component={NavLink}
                  to={item.to}
                  end
                  leftSection={
                    <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                  }
                  className={itemClass}
                  aria-current={active ? "page" : undefined}
                  onClick={onNavigate}
                >
                  {item.label}
                </Menu.Item>
              );
            })}
          </div>
        </Menu.Dropdown>
      </Menu>
    ) : (
      <>
        <button
          type="button"
          onClick={toggleCredit}
          className={creditsBtnClass}
          aria-expanded={openCredit}
          aria-controls="credit-links"
        >
          <span className={styles.icon}>
            <CreditCard {...ICON_PROPS} />
          </span>
          <span className={styles.label}>Credits</span>
          <ChevronDown
            size={16}
            strokeWidth={1.8}
            className={`${styles.chevron} ${openCredit ? styles.chevronOpen : ""}`}
            aria-hidden="true"
          />
        </button>

        {openCredit && (
          <div id="credit-links" className={styles.subMenu}>
            {creditItems.map((item) => {
              const Icon = ICONS[item.iconKey] || HandCoins;

              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end
                  onClick={onNavigate}
                  className={subLinkClass}
                >
                  <span className={styles.icon}>
                    <Icon {...ICON_PROPS} />
                  </span>
                  <span className={styles.label}>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        )}
      </>
    );
  };

  return (
    <aside
      id="app-sidebar"
      className={[
        styles.container,
        collapsed ? styles.collapsed : "",
        mobileOpen ? styles.mobileOpen : "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label="Sidebar"
    >
      <div className={styles.brandRow}>
        <Link
          to="/Dashboard"
          className={styles.brandLink}
          aria-label="STM Shop Dashboard"
          onClick={onNavigate}
        >
          <span className={styles.brandMark} aria-hidden="true">
            S
          </span>
          <span className={styles.title}>STM Shop</span>
        </Link>
        <button
          type="button"
          className={styles.mobileClose}
          onClick={onCloseMobile}
          aria-label="Close navigation"
        >
          <X size={20} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>

      <nav className={styles.nav} aria-label="Main navigation">
        {navGroups.map((group) => (
          <div
            key={group.id}
            className={styles.navGroup}
            role="group"
            aria-labelledby={`nav-group-${group.id}`}
          >
            <div
              id={`nav-group-${group.id}`}
              className={styles.groupLabel}
            >
              {group.label}
            </div>

            {group.items.map((item) => (
              <NavItemLink
                key={item.to}
                item={item}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
            ))}

            {group.hasCredits && renderCredits(group.creditItems || [])}
          </div>
        ))}
      </nav>

      <div className={styles.footer}>
        <SidebarTooltip enabled={collapsed} label="Lock shop">
          <button
            type="button"
            className={`${styles.link} ${styles.lockBtn}`}
            onClick={handleLock}
            disabled={locking}
            aria-label={collapsed ? "Lock shop" : undefined}
          >
            <span className={styles.icon}>
              <LockIcon {...ICON_PROPS} />
            </span>
            <span className={styles.label}>{locking ? "Locking..." : "Lock"}</span>
          </button>
        </SidebarTooltip>
        <SidebarTooltip enabled={collapsed} label="Expand sidebar">
          <button
            type="button"
            className={`${styles.link} ${styles.collapseBtn}`}
            onClick={handleToggleSidebar}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="app-sidebar"
          >
            <span className={styles.icon}>
              {collapsed ? (
                <PanelLeftOpen {...ICON_PROPS} />
              ) : (
                <PanelLeftClose {...ICON_PROPS} />
              )}
            </span>
            <span className={styles.label}>Collapse</span>
          </button>
        </SidebarTooltip>
      </div>
    </aside>
  );
}

export default SideBar;
