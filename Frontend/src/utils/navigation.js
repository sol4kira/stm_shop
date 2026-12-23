// Role-aware navigation. Icon names are resolved to lucide components in
// SideBar so this module stays plain data and can be unit tested in Node.

export const OWNER_ONLY_PATHS = [
  "/Purchases",
  "/Suppliers",
  "/Supplier",
  "/Report",
  "/credits/supplier",
  "/Settings",
];

const OWNER_GROUPS = [
  {
    id: "operations",
    label: "Operations",
    items: [
      { to: "/Dashboard", label: "Dashboard", iconKey: "dashboard" },
      { to: "/Products", label: "Products", iconKey: "products" },
      { to: "/Purchases", label: "Purchases", iconKey: "purchases" },
      { to: "/Sales", label: "Sales", iconKey: "sales" },
    ],
  },
  {
    id: "contacts",
    label: "Contacts & credit",
    items: [
      { to: "/Customers", label: "Customers", iconKey: "customers" },
      { to: "/Suppliers", label: "Suppliers", iconKey: "suppliers" },
    ],
    hasCredits: true,
    creditItems: [
      { to: "/credits/customer", label: "Customer Credits", iconKey: "customerCredits" },
      { to: "/credits/supplier", label: "Supplier Credits", iconKey: "supplierCredits" },
    ],
  },
  {
    id: "insights",
    label: "Insights",
    items: [{ to: "/Report", label: "Reports", iconKey: "report" }],
  },
  {
    id: "shop",
    label: "Shop",
    items: [{ to: "/Settings", label: "Settings", iconKey: "settings" }],
  },
];

const SALES_GROUPS = [
  {
    id: "operations",
    label: "Operations",
    items: [
      { to: "/Dashboard", label: "Dashboard", iconKey: "dashboard" },
      { to: "/Products", label: "Products", iconKey: "products" },
      { to: "/Sales", label: "Sales", iconKey: "sales" },
    ],
  },
  {
    id: "contacts",
    label: "Contacts & credit",
    items: [{ to: "/Customers", label: "Customers", iconKey: "customers" }],
    hasCredits: true,
    creditItems: [
      { to: "/credits/customer", label: "Customer Credits", iconKey: "customerCredits" },
    ],
  },
];

function normalizePath(value) {
  const trimmed = String(value || "").replace(/\/+$/, "").toLowerCase();
  return trimmed || "/";
}

function matchesPath(pathname, base) {
  const path = normalizePath(pathname);
  const root = normalizePath(base);
  return path === root || path.startsWith(`${root}/`);
}

export function getNavGroups(role) {
  return role === "sales" ? SALES_GROUPS : OWNER_GROUPS;
}

export function isPathAllowed(role, pathname) {
  if (role !== "sales") return true;
  return !OWNER_ONLY_PATHS.some((path) => matchesPath(pathname, path));
}

// Sales staff can browse the catalogue but never add, edit, or archive items.
export function canManageProducts(role) {
  return role === "owner";
}

// Only the owner records customer/supplier credit payments; sales staff can
// view credit balances and payment history.
export function canRecordCreditPayments(role) {
  return role === "owner";
}
