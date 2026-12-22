# Owner & Sales Interfaces Implementation Plan

**Branch:** `v3` (keep version 3.0; never merge to `main` without explicit confirmation)
**Repo root:** `C:\Users\kirub\Documents\Stm-Shop\stm_shop`
**Date:** 2026-12-22

## Goal

Add a second, sales-staff interface on the existing STM Shop app while the owner keeps the
current full interface.

- One login page, one app. Each `shopkeeper` account has a `role` of `owner` or `sales`.
- **Sales** sees: Dashboard (without purchase/supplier panels), Products (view-only, no
  purchasing price), Sales, Customers (read-only), Customer Credits.
- **Sales** does NOT get: Report, Suppliers, Supplier Credits, Purchases, Settings, supplier
  credits, add/edit/archive products or customers.
- Both roles get the 3 new columns on the credit ledgers: **TIN**, **Company represented**,
  **Outstanding debt**.
- Both roles get an **Outstanding credits** button in the customer modal that opens Customer
  Credits filtered to that customer.
- Unit label `pec` displays as **`pcs`** everywhere (no DB code change).
- Sales page: choosing an item shows **remaining stock** per line; under the total it shows
  **balance due**. Selecting a customer shows their **outstanding debt**. If that debt is
  **greater than the configured limit (default 50,000 ETB)**, a credit sale is blocked until
  the customer pays; cash/mobile sales still work for the full amount.
- Owner gets a **Settings** page to change the outstanding-debt limit.

## Constraints / Non-goals

- Do NOT touch `docs/superpowers/plans/2026-12-19-v3.0.0.md` (unrelated whitespace edit).
- Never print, stage, or commit `Backend/.env` or `Backend/ca.pem`, or any real credential.
- Demo videos live outside the repo (`C:\Users\kirub\Documents\Stm-Shop\demo-videos`).
- Do NOT merge `v3` to `main` or v2.
- No migration framework exists. `DataBase/schema.sql` is the provisioning source for an
  empty DB; local existing DB gets the matching `ALTER`/`CREATE` statements manually (Task 1).
- Follow TDD: failing test first, then minimal implementation, then refactor. Commit each
  task on `v3`. Push only at the end after `/verify`.

## Commands

- Backend tests: `npm test` in `stm_shop\Backend` (runs `node --test`)
- Frontend unit tests: `npm test` in `stm_shop\Frontend` (`node --test src/utils/*.test.js`)
- Frontend lint: `npm run lint` in `stm_shop\Frontend`
- Frontend build: `npm run build` in `stm_shop\Frontend`
- Dev servers for manual/Playwright checks (already running locally on 3307/3000/5173):
  - frontend `http://localhost:5173`
  - backend cwd `C:\Users\kirub\AppData\Local\Temp\opencode\local-demo-backend`,
    `node C:\Users\kirub\Documents\Stm-Shop\stm_shop\Backend\Src\server.js`
  - `Backend/.env` and temp DB seed are read from temp cwd; never echo them.

---

## Task 1: Schema — roles, party TIN/company, settings table

**Files:**
- Modify `Backend/DataBase/schema.sql`
- Modify `Backend/tests/schemaContract.test.js`

**Changes in `schema.sql`:**
1. `customer` table, after `customerPhoneNumber`: add

   ```sql
   customerTin     varchar(64)  NOT NULL DEFAULT '',
   customerCompany varchar(120) NOT NULL DEFAULT '',
   ```

2. `supplier` table, after `supplierPhoneNumber`: add

   ```sql
   supplierTin     varchar(64)  NOT NULL DEFAULT '',
   supplierCompany varchar(120) NOT NULL DEFAULT '',
   ```
3. `shopkeeper` table: add

   ```sql
   role enum('owner','sales') NOT NULL DEFAULT 'owner',
   ```

   Update the comment above it: one account per person, owner is the full interface, sales is
   the restricted interface. The existing single `SHOPKEEPER_USERNAME` account keeps
   `owner` via the default.
4. New table before `session`:

   ```sql
   -- Shop-wide configuration (key/value). max_customer_debt is the outstanding
   -- customer credit threshold in ETB above which a new credit sale is blocked.
   CREATE TABLE shop_setting (
       settingKey   varchar(64)  NOT NULL,
       settingValue varchar(255) NOT NULL,
       updatedAt    timestamp    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
       PRIMARY KEY (settingKey)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
   ```

   Seed near the bottom (plain DML, schema already targets a fresh DB):

   ```sql
   INSERT INTO shop_setting (settingKey, settingValue)
   VALUES ('max_customer_debt', '50000.00');
   ```

**Tests (RED first in `schemaContract.test.js`):**
- `customer` block contains `customerTin` and `customerCompany`.
- `supplier` block contains `supplierTin` and `supplierCompany`.
- `shopkeeper` block contains `role enum('owner','sales') NOT NULL DEFAULT 'owner'`.
- Schema contains `CREATE TABLE shop_setting`, `max_customer_debt`, and seeded value
  `'50000.00'`.
- Existing tests keep passing.

**Local DB application (not committed):** run against local MySQL 3307 database used by the
temp demo backend:

```sql
ALTER TABLE customer
  ADD COLUMN customerTin varchar(64) NOT NULL DEFAULT '' AFTER customerPhoneNumber,
  ADD COLUMN customerCompany varchar(120) NOT NULL DEFAULT '' AFTER customerTin;
ALTER TABLE supplier
  ADD COLUMN supplierTin varchar(64) NOT NULL DEFAULT '' AFTER supplierPhoneNumber,
  ADD COLUMN supplierCompany varchar(120) NOT NULL DEFAULT '' AFTER supplierTin;
ALTER TABLE shopkeeper
  ADD COLUMN role enum('owner','sales') NOT NULL DEFAULT 'owner' AFTER username;
CREATE TABLE IF NOT EXISTS shop_setting (...same definition...);
INSERT IGNORE INTO shop_setting (settingKey, settingValue) VALUES ('max_customer_debt','50000.00');
```

Also update the temp reset script (`C:\Users\kirub\AppData\Local\Temp\opencode\reset-local-demo.cjs`)
to create **two** logins — an owner and a sales account — with the sales account password
taken from a local env var or a local-only non-committed choice, and to seed `max_customer_debt`.
Do not write the sales password into the repo.

**Verify:** `npm test -- schemaContract.test.js` (or full `npm test`) in `Backend`.
**Commit:** `feat(db): add roles, party TIN/company, and shop settings schema`

---

## Task 2: Backend auth role plumbing

**Files:**
- Modify `Backend/Src/Config/sessionStore.js`
- Modify `Backend/Src/Routes/authRoute.js`
- Modify `Backend/Src/Middleware/auth.js`
- Modify `Backend/scripts/seedShopkeeper.js`
- Modify `Backend/tests/authFlow.test.js`, `Backend/tests/sessionStore.test.js`

**Interfaces:**
- `sessionStore.getSession(token)` SELECT adds `k.role` and returns it on the session object:
  `{ shopkeeperId, username, role, csrfToken, createdAt }`.
- `POST /api/auth/login` response adds `role: user.role`; its shopkeeper SELECT becomes
  `SELECT shopkeeperId, username, passwordHash, role FROM shopkeeper WHERE username = ? LIMIT 1`.
- `GET /api/auth/me` response adds `role: req.session.role`.
- `Middleware/auth.js` adds:

  ```js
  function requireRole(...allowedRoles) {
    return function authorizeRole(req, res, next) {
      const role = req.session && req.session.role;
      if (!role || !allowedRoles.includes(role)) {
        return res.status(403).json({ message: 'Forbidden' });
      }
      return next();
    };
  }
  ```

  Export `requireRole`.
- `seedShopkeeper.js`: read `SHOPKEEPER_ROLE` (trimmed, lowercase), allowed `owner|sales`,
  default `owner`; reject anything else. Insert/update both `role` and `passwordHash`:

  ```sql
  INSERT INTO shopkeeper (username, passwordHash, role)
  VALUES (?, ?, ?)
  ON DUPLICATE KEY UPDATE passwordHash = VALUES(passwordHash), role = VALUES(role)
  ```

  Log the saved role. Document usage in the header comment:
  `SHOPKEEPER_ROLE=sales SHOPKEEPER_USERNAME=sales1 SHOPKEEPER_PASSWORD=... npm run seed:shopkeeper`.

**Tests (RED first):**
- `authFlow.test.js`: harness user gains `role: 'owner'`; login and `/me` responses include
  `role`; add a sales user and assert login returns `role: 'sales'`; `requireRole('owner')`
  returns 403 for sales session, 200/next for owner session.
- `sessionStore.test.js`: mocked query includes `k.role` and session exposes it.

**Verify:** backend `npm test`.
**Commit:** `feat(auth): add owner/sales role to sessions, login, and seed script`

---

## Task 3: Backend role-based route protection, settings API, hidden purchase price

**Files:**
- Modify `Backend/Src/server.js`
- Modify `Backend/Src/Routes/saleCreditRouter.js`? (NO — only Task 4 adds route there.)
- Modify `Backend/Src/Routes/productRoute.js`? (guard stays in `server.js`; no route edits needed)
- New `Backend/Src/Utils/settings.js`
- New `Backend/Src/Controllers/settingsControllers.js`
- New `Backend/Src/Routes/settingsRoute.js`
- Modify `Backend/Src/Controllers/productControllers.js`
- New `Backend/tests/settings.test.js`
- New `Backend/tests/roleAccess.test.js`
- Modify `Backend/tests/productControllers.test.js` (hidden price tests)

**6.1 Settings util + controller + route**

`Backend/Src/Utils/settings.js`:

```js
const DEFAULT_MAX_CUSTOMER_DEBT = 50000;
const MAX_CUSTOMER_DEBT_KEY = 'max_customer_debt';

// Returns the configured limit as a number. Missing/invalid rows fall back to
// the default so a bad row cannot accidentally disable the credit block.
async function getMaxCustomerDebt(queryable) {
  const [rows] = await queryable.query(
    'SELECT settingValue FROM shop_setting WHERE settingKey = ? LIMIT 1',
    [MAX_CUSTOMER_DEBT_KEY]
  );
  const value = Number(rows?.[0]?.settingValue);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_MAX_CUSTOMER_DEBT;
}

async function setMaxCustomerDebt(queryable, amount) { /* INSERT ... ON DUPLICATE KEY UPDATE */ }

module.exports = { DEFAULT_MAX_CUSTOMER_DEBT, MAX_CUSTOMER_DEBT_KEY, getMaxCustomerDebt, setMaxCustomerDebt };
```

`settingsControllers.js`:
- `getSettings(req, res)`: `res.json({ maxCustomerDebt: await getMaxCustomerDebt(db) })`.
- `updateSettings(req, res)`: validate `req.body.maxCustomerDebt` with `toCents` from
  `Utils/money.js`; reject null/negative/over `MAX_AMOUNT_CENTS` with 400
  `{ message: 'A valid non-negative debt limit is required' }`; call
  `setMaxCustomerDebt(db, centsToAmount(cents))` or decimal string; return 200
  `{ maxCustomerDebt: centsToNumber(cents) }`.

`settingsRoute.js`: `router.get('/', getSettings); router.put('/', requireRole('owner'), updateSettings);`

`server.js`: `const settingsRoute = require('./Routes/settingsRoute.js');` and mount after
auth middleware: `app.use('/api/settings', settingsRoute);` before the 404 handler.

**6.2 Role guards in `server.js`**

After `app.use('/api', requireAuth, requireCsrf);`, keep the existing order but replace mounts:

```js
const ownerOnly = requireRole('owner');
const ownerOnlyWrites = (req, res, next) =>
  SAFE_METHODS.has((req.method || 'GET').toUpperCase()) ? next() : ownerOnly(req, res, next);

app.use('/api/products', ownerOnlyWrites, productRoute);
app.use('/api/supplier', ownerOnly, suppliersRoute);
app.use('/api/customer', ownerOnlyWrites, customerRoute);
app.use('/api/sales', saleRoute);
app.use('/api/purchase', ownerOnly, purchaseRoute);
app.use('/api/purchase-credit', ownerOnly, purchaseCreditRoute);
app.use('/api/sale-credit', saleCreditRoute);
app.use('/api/reports', ownerOnly, reportRoute);
app.use('/api/settings', settingsRoute);
```

(Writes = POST/PUT/PATCH/DELETE; GET/HEAD/OPTIONS pass through.)

**6.3 Hide purchase price from sales**

In `productControllers.js`, add helper:

```js
// Sales staff may read products but must never receive cost prices. Only the
// sales role is stripped so owner and internal/unit-test calls are unchanged.
function stripPurchasePriceForSales(req, rows) {
  if (req.session?.role !== 'sales') return rows;
  return rows.map((row) => {
    const copy = { ...row };
    delete copy.productPurchasingPrice;
    return copy;
  });
}
```

Apply to every product read response: `getAllProducts`, `getProductById`, and
`getLowStockProducts` (rows/row as each returns). Keep response shapes otherwise identical.

**Tests (RED first):**
- `settings.test.js` with mocked `db` (see `tests/listQueries.test.js` for require-cache mock
  pattern): `GET /api/settings` returns `{ maxCustomerDebt: 50000 }` when row is `'50000.00'`;
  falls back to 50000 when row missing/invalid; `PUT` validates (400 on `-1`, `'abc'`,
  `null`), updates row and returns number.
- `roleAccess.test.js` using `createApp({ db })` + `tests/helpers/requestServer.js` with
  sessionStore/getSession mocked? Simpler: test the `requireRole` middleware directly
  (owner/sales/missing session) AND test `createApp` route table by having a mocked `db`
  where GET `/api/supplier` as sales returns 403 before any DB call. Use existing
  `tests/helpers/requestServer.js` (`listen`, `request`, `close`, `getCookie`) with the real
  login flow mocked like `authFlow.test.js` if feasible; otherwise unit-test the middleware
  and assert the read/write/owner protections through a small Express app with `requireRole`.
  Required assertions:
  - sales GET `/api/products` reaches the product handler and omits `productPurchasingPrice`;
  - sales POST `/api/products` gets 403; owner POST passes the guard;
  - sales GET `/api/supplier`, `/api/purchase`, `/api/purchase-credit`, `/api/reports` get 403;
  - sales GET `/api/customer` passes; sales POST/PUT/DELETE `/api/customer` get 403;
  - sales GET/POST `/api/sales` pass; sales GET/POST `/api/sale-credit` pass;
  - sales PUT `/api/settings` gets 403; sales GET `/api/settings` passes.
- `productControllers.test.js`: sales request strips `productPurchasingPrice` from list,
  single, and low-stock responses; owner response keeps it.

**Verify:** backend `npm test`.
**Commit:** `feat(api): enforce owner/sales route permissions and add settings API`

---

## Task 4: Backend TIN/company fields + customer outstanding endpoint

**Files:**
- Modify `Backend/Src/Controllers/customerControllers.js`
- Modify `Backend/Src/Controllers/supplierControllers.js`
- Modify `Backend/Src/Controllers/saleCreditControllers.js`
- Modify `Backend/Src/Routes/saleCreditRouter.js`
- Add/extend tests: `Backend/tests/customerControllers.test.js`,
  `Backend/tests/supplierControllers.test.js`, `Backend/tests/saleCreditControllers.test.js`
  (create if absent; use the require-cache `db` mock pattern from `listQueries.test.js`).

**4.1 Customer/supplier fields**
- Add local helper (same shape in both controllers):

  ```js
  function readOptionalText(value, maxLength) {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length <= maxLength ? trimmed : null;
  }
  ```

- `readCustomerBody(body)` returns `{ customerName, customerPhoneNumber, customerTin, customerCompany }`
  where `customerTin = readOptionalText(body?.customerTin, 64)` and
  `customerCompany = readOptionalText(body?.customerCompany, 120)`; returns null if name/phone
  invalid or either optional field is `null`.
- Update `createCustomer` INSERT and `updateCustomer` UPDATE to store both columns. Reads
  already use `SELECT *`, so fields come back automatically.
- `supplierControllers.js`: same with `supplierTin` (64) / `supplierCompany` (120), touching
  `readSupplierBody`, `createSupplier`, `updateSupplier`.

**4.2 Outstanding debt endpoint**

In `saleCreditControllers.js` add:

```js
// Sum of unpaid customer credit; 0 when the customer has no open credits.
const getCustomerOutstandingDebt = async (req, res) => {
  const { customerId } = req.params;
  try {
    const [rows] = await db.query(
      `SELECT COALESCE(SUM(saleCreditAmount), 0) AS outstandingDebt
         FROM sale_credit
        WHERE customerId = ? AND saleCreditAmount > 0`,
      [customerId]
    );
    res.status(200).json({
      customerId: Number(customerId),
      outstandingDebt: toMoney(rows[0]?.outstandingDebt) ?? 0,
    });
  } catch (error) {
    return serverError(res, error, 'saleCreditControllers');
  }
};
```

Export it; register in `saleCreditRouter.js` as
`router.get('/outstanding/:customerId', getCustomerOutstandingDebt);` (place it next to the
other `/customer/...` route, before `/:id`).

**Tests (RED first):**
- Customer create persists tin/company; omitted fields default `''`; over-long tin (>64) or
  company (>120) returns 400; update persists the fields.
- Supplier equivalents.
- Outstanding handler: returns `{ customerId: 7, outstandingDebt: 28020 }` for value
  `'28020.00'` and `0` for `'0'`; SQL includes `saleCreditAmount > 0` and parameterizes
  `customerId`.

**Verify:** backend `npm test`.
**Commit:** `feat(api): store TIN/company for parties and expose customer outstanding debt`

---

## Task 5: Backend credit-limit enforcement on sales

**Files:**
- Modify `Backend/Src/Controllers/salesControllers.js`
- Modify `Backend/tests/saleIdempotency.test.js` or add `Backend/tests/saleCreditLimit.test.js`
  (create if absent; reuse the transactional `db` mock style from `saleStock.test.js` /
  `saleIdempotency.test.js`).

**Behavior:** inside `createSale`, after validation and the stock check, and before inserting
the sale: if the sale creates customer credit (`creditCents > 0`, i.e. remaining unpaid
portion — equivalently a `credit` payment with part unpaid) and `customerId > 0`:

1. `const maxDebt = await getMaxCustomerDebt(conn);` (import from `../Utils/settings.js`;
   `conn` and pool both have `.query`).
2. Query outstanding on the same transaction connection:

   ```sql
   SELECT COALESCE(SUM(saleCreditAmount), 0) AS outstandingDebt
     FROM sale_credit WHERE customerId = ? AND saleCreditAmount > 0
   ```

3. If `outstandingDebt > maxDebt` (strictly greater; equal is allowed): rollback, return
   `409 { message: 'Customer outstanding debt exceeds the limit. Collect a payment first.' }`.
4. Cash/mobile sales, and credit sales with zero credit portion, are not blocked.

Note: `sale_credit` rows are created only when there is a credit amount; if no separate
credit insert exists yet, the check still runs against existing `sale_credit` sums before
inserting the new sale. If credit rows are inserted earlier in the transaction in
`salesControllers.js`, move the check above them so the new sale's own credit is not counted.

**Tests (RED first):**
- Outstanding `50001` with max `50000` and credit sale → 409, rollback called, no sale INSERT.
- Outstanding `50000` (equal) with credit sale → allowed (201).
- Outstanding `90000` with cash sale (no credit) → allowed.
- Sales-role caller is not required for the guard (applies to any authenticated role).

**Verify:** backend `npm test`.
**Commit:** `feat(sales): block credit sales when customer debt exceeds configured limit`

---

## Task 6: Frontend `pcs` unit label

**Files:**
- Modify `Frontend/src/utils/units.js`
- Modify `Frontend/src/utils/units.test.js`
- Check `Frontend/src/utils/saleForm.test.js` and any other frontend test referencing
  `"pec"`/`"piece"` output; update expectations.

**Changes:**
- `UNIT_NAMES.pec = "pcs"` (keep code `"pec"` in DB/API).
- `UNIT_OPTIONS` entry `{ code: "pec", label: "Pcs (pec)" }`.
- This automatically makes:
  - unit tag `(pcs)`, placeholder `Qty (pcs)`, aria-label `Quantity in pcs`;
  - validation message `pcs quantity must be a whole number, 0 or more.`;
  - `describeQuantityWithUnit("200", "pec")` → `"200 pcs"`;
  - `formatQuantityWithUnit` still prints the code `pec` — change its display to use a
    display abbreviation: add `UNIT_ABBREVIATIONS = { ctn: "ctn", pec: "pcs", mt: "mt" }`
    (or map inside `formatQuantityWithUnit`) so `formatQuantityWithUnit("200", "pec")` →
    `"200 pcs"`. Update tests accordingly (`200 pcs`, `2.5 mt`, `5 ctn`).
- Update `units.test.js` expectations: `unitName("pec") === "pcs"`,
  `UNIT_OPTIONS` labels `["Carton (ctn)", "Pcs (pec)", "Meter (mt)"]`,
  `describeQuantityWithUnit("200","pec") === "200 pcs"`.
- Backend `Utils/units.js` keeps the storage codes; update only comments/validation wording if
  any user-facing "piece" remains (search frontend for `piece`/`Piece` and replace display
  copy).

**Verify:** frontend `npm test`, `npm run lint`, `npm run build`.
**Commit:** `feat(ui): label piece units as pcs`

---

## Task 7: Frontend role-aware nav, routes, and auth context

**Files:**
- New `Frontend/src/utils/navigation.js`
- New `Frontend/src/utils/navigation.test.js`
- New `Frontend/src/context/AuthContext.jsx`
- Modify `Frontend/src/App.jsx`
- Modify `Frontend/src/components/SideBar.jsx`
- Modify `Frontend/src/pages/Login.jsx` only if it drops fields from the login response
  (verify `onAuthenticated` receives the full response including `role`).

**7.1 Pure navigation/routing util (`navigation.js`)**

```js
export const OWNER_ONLY_PATHS = ["/Purchases", "/Suppliers", "/Supplier", "/Report", "/credits/supplier", "/Settings"];

export function isPathAllowed(role, pathname) { /* owner: true; sales: false for owner-only paths or any path starting with /credits/supplier; otherwise true */ }

export function getNavGroups(role) {
  // returns the same shape SideBar uses:
  // [{ id, label, items: [{ to, label, iconKey }], hasCredits?, creditItems? }]
  // owner: current groups + { id: "shop", label: "Shop", items: [{ to: "/Settings", label: "Settings", iconKey: "settings" }] }
  // sales: operations [Dashboard, Products, Sales]; contacts [Customers] + credits submenu [Customer Credits] only; no insights/settings
}
```

Keep icon components in `SideBar.jsx`; `navigation.js` exposes `iconKey` strings
(`"dashboard"`, `"products"`, `"purchases"`, `"sales"`, `"customers"`, `"suppliers"`,
`"customerCredits"`, `"supplierCredits"`, `"report"`, `"settings"`) mapped to lucide icons
(`Settings` icon for Settings).

**Tests (`navigation.test.js`, run by `npm test`):**
- `getNavGroups("owner")` contains all 8 existing entries + Settings; credit items include
  both customer and supplier.
- `getNavGroups("sales")` destinations are exactly
  `["/Dashboard", "/Products", "/Sales", "/Customers", "/credits/customer"]`; no
  `/Purchases`, `/Suppliers`, `/credits/supplier`, `/Report`, `/Settings`.
- `isPathAllowed("sales", "/Report") === false`, `"/Suppliers"`, `"/Purchases"`,
  `"/credits/supplier"`, `"/Settings"`, `"/credits/supplier/anything"` false; `"/Sales"`,
  `"/Products"`, `"/Customers"`, `"/credits/customer"`, `"/Dashboard"` true.
- `isPathAllowed("owner", ...)` true for all.

**7.2 `AuthContext.jsx`**

```jsx
import { createContext, useContext } from "react";
const AuthContext = createContext(null);
export function AuthProvider({ user, children }) {
  return <AuthContext.Provider value={user}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const user = useContext(AuthContext);
  if (!user) throw new Error("useAuth must be used within AuthProvider");
  return user;
}
```

**7.3 `App.jsx`**
- Wrap the authenticated shell (`<div className={styles.shell}>...`) in
  `<AuthProvider user={authState.user}>`.
- `const role = authState.user?.role === "sales" ? "sales" : "owner";` (backward-safe default
  owner for old sessions).
- Add `OwnerRoute`:

  ```jsx
  function OwnerRoute({ role, children }) {
    return role === "owner" ? children : <Navigate replace to="/Dashboard" />;
  }
  ```

- Routes: add `<Route path="/Settings" element={<OwnerRoute role={role}><Settings /></OwnerRoute>} />`;
  wrap `/Purchases`, `/Suppliers`, `/Report`, `/credits/supplier` elements with
  `OwnerRoute`.
- Pass `role={role}` to `SideBar`.

**7.4 `SideBar.jsx`**
- Replace hard-coded item arrays with `getNavGroups(role)`; map `iconKey` to lucide icons
  via an `ICONS` object. Render groups/credit submenu as today.
- For sales, the Credits control must not render the supplier item. Since sales has only one
  credit destination, keep the collapsible group behavior with the single Customer Credits
  link (simplest: keep the same dropdown logic driven by `group.creditItems.length`).

**Verify:** frontend `npm test`, `npm run lint`, `npm run build`.
**Commit:** `feat(ui): role-aware sidebar, routes, and auth context`

---

## Task 8: Owner Settings page

**Files:**
- New `Frontend/src/pages/Settings.jsx`
- New `Frontend/src/utils/settings.js`
- New `Frontend/src/utils/settings.test.js`
- (Route/sidebar already wired in Task 7.)

**Util (`settings.js`):**
- `parseDebtLimit(raw)`: trims string/number; returns a non-negative finite number ≤
  1,000,000,000 (matching `MAX_AMOUNT_CENTS` cents cap) with at most 2 decimals, else `null`.
- `formatDebtLimitForInput(value)`: number/string → input string (`"50000"` or `"50000.00"`).

**Page (`Settings.jsx`):**
- Uses product.module.css styles for consistency.
- On mount (and Refresh button): `requestJson(`${API_URL}/api/settings`)` with abort
  handling, store `maxCustomerDebt`; show read error banner on failure.
- Label `Maximum customer outstanding debt (ETB)`, input `id="max-customer-debt"` type
  `number` min `0` step `0.01`.
- `Save settings` button uses `useMutation` PUT `${API_URL}/api/settings` body
  `{ maxCustomerDebt: parsed }`; disabled while pending or invalid; inline error for invalid
  value; toast `Settings saved`; server error banner on failure; updates displayed value
  from response.
- Use `role` from `useAuth()` only as defense in depth: if not owner, render nothing (route
  already guards).

**Tests:** `settings.test.js` for `parseDebtLimit` valid/invalid values and formatting.
**Verify:** frontend `npm test`, `npm run lint`, `npm run build`; manual owner login opens
Settings and persists a new limit across refresh.
**Commit:** `feat(ui): add owner settings page for credit limit`

---

## Task 9: Products page — hide purchase price and view-only for sales

**Files:**
- Modify `Frontend/src/pages/Products.jsx`
- Modify `Frontend/src/utils/navigation.js` + test if adding a helper
  `canManageProducts(role)` (preferred, testable).

**Changes:**
- `const { role } = useAuth(); const canManage = role === "owner";`
- Top actions: render `Add product` button only when `canManage`.
- Table `<thead>`/`<tbody>`: omit the `Purchasing Price` `<th>` and corresponding `<td>` when
  `!canManage` (column count stays aligned).
- Search fields list currently includes `item.productPurchasingPrice` (line ~102). Exclude it
  for sales to avoid matching on a hidden/absent value.
- Sort select: hide the `purchase-price` option when `!canManage`; guard sort comparator so
  `sortBy === "purchase-price"` falls back to name for sales.
- Row name: owner gets the existing `rowButton` opening `openEdit`; sales renders a plain
  `<span>{item.productName}</span>` (no edit modal, no archive badge action). Archived filter
  checkbox can stay (GET is allowed).
- Backend already strips `productPurchasingPrice` for sales, so nothing depends on it in
  sales mode.

**Tests:** extend `navigation.test.js` with `canManageProducts("owner") === true`,
`canManageProducts("sales") === false`.
**Verify:** frontend `npm test`, `npm run lint`, `npm run build`; Playwright/manual as sales:
Products has no Purchasing Price column, no Add product button, clicking a product does
nothing; network response for `/api/products` has no `productPurchasingPrice`.
**Commit:** `feat(ui): make products view-only without cost prices for sales`

---

## Task 10: Customers page — TIN/company, read-only for sales, outstanding credits button

**Files:**
- Modify `Frontend/src/pages/Customers.jsx`

**Changes:**
- `const { role } = useAuth(); const canManage = role === "owner";`
- `EMPTY_FORM = { customerName: "", customerPhoneNumber: "", customerTin: "", customerCompany: "" }`.
- Add fields to the **Add customer** modal: `TIN` (`id="new-customer-tin"`) and
  `Company represented` (`id="new-customer-company"`), inputs bound to `newCustomer.customerTin`
  / `newCustomer.customerCompany`, optional.
- Add same fields to the **Customer details** edit modal:
  `id="edit-customer-tin"`, `id="edit-customer-company"`, disabled when archived/busy.
- Sales:
  - hide the `Add customer` button;
  - keep row buttons opening the customer details modal (read-only);
  - disable all inputs when `!canManage`; hide the Save changes / Archive / Restore buttons
    and confirmation controls; show a small note e.g. "View only — the owner manages customer
    details."
- **Outstanding credits button** in the customer details modal (both roles):
  - text `Outstanding credits`;
  - clicking navigates to `/credits/customer?partyId=${editData.customerId}` using
    `useNavigate()` (only when modal is not busy; owner changes are not auto-saved — that's
    acceptable, navigation discards unsaved edits);
  - render it in the modal button row independently of `canManage` and outside the
    confirmAction block (e.g. as a separate `secondaryButton` always visible).

**Verify:** frontend `npm test`, `npm run lint`, `npm run build`; Playwright/manual:
- owner adds a customer with TIN + company → values shown when reopened;
- sales opens customer modal → inputs disabled, no Save/Archive/Add customer, but
  `Outstanding credits` button present;
- clicking `Outstanding credits` lands on `/credits/customer?partyId=<id>` showing only that
  customer's credits (Task 11).
**Commit:** `feat(ui): add TIN/company customer fields, read-only sales view, outstanding credits link`

---

## Task 11: Credit ledger — TIN, Company represented, Outstanding debt columns + party filter

**Files:**
- Modify `Frontend/src/utils/creditLedger.js`
- Modify `Frontend/src/utils/creditLedger.test.js`
- Modify `Frontend/src/components/CreditLedger.jsx`
- Modify `Frontend/src/pages/CustomerCredits.jsx` config
- Modify `Frontend/src/pages/SupplierCredits.jsx` config

**11.1 Pure helpers (`creditLedger.js`)** — add and test:

```js
// Sums each party's remaining open credit across all rows.
export function buildOutstandingByParty(credits, partyIdKey, creditAmountKey) {
  // Map keyed by String(partyId) -> number (cents-safe rounding optional; amounts are numbers)
  // Only positive remaining amounts count.
}

export function filterCreditsByParty(credits, partyIdKey, partyId) {
  // returns all credits when partyId is empty/null, else rows whose partyId matches (string compare)
}
```

Tests: two rows same customer 8000 + 2000 → map 10000; zero/negative ignored; missing ids
ignored; filter by party returns only matching rows; empty partyId returns input.

**11.2 Config additions**
- `CustomerCredits.jsx`: `partyTinKey: "customerTin"`, `partyCompanyKey: "customerCompany"`.
- `SupplierCredits.jsx`: `partyTinKey: "supplierTin"`, `partyCompanyKey: "supplierCompany"`.

**11.3 `CreditLedger.jsx`**
- Read party filter from URL: `const [searchParams, setSearchParams] = useSearchParams();`
  `const partyFilterId = searchParams.get("partyId") || ""`.
- In `sortedCredit` computation: map each row to include `partyTin: party?.[config.partyTinKey] || ""`
  and `partyCompany: party?.[config.partyCompanyKey] || ""` and `partyId: item[config.partyIdKey]`.
  Use the full `credit` list to compute `outstandingByParty = buildOutstandingByParty(credit, config.partyIdKey, config.creditAmountKey)`
  so the total is not affected by search/filter. Apply `filterCreditsByParty(sortedOrMappedRows, ...)`
  before search filtering; add `partyTin`, `partyCompany`, and `outstandingDebt` to the search
  fields object.
- Table columns: after `config.partyColumnLabel` add `TIN`, `Company represented`; after
  `Remaining` add `Outstanding debt`. Order:
  Party | TIN | Company represented | Initial Amount | Paid | Remaining | Outstanding debt | Payment date | Record Column | Action.
  Cells show `partyTin || "—"`, `partyCompany || "—"`,
  `formatMoney(outstandingByParty.get(String(partyId)) || 0)`.
- When `partyFilterId` is set, show a banner/filter row above the table:
  `Showing open credits for <partyName || Unknown>` with a `Clear filter` button that deletes
  `partyId` from search params (`setSearchParams(next, { replace: true })`). The outstanding
  columns still show the party's total unpaid debt.
- Keep all existing payment/history/detail modal behavior unchanged.

**Verify:** frontend `npm test`, `npm run lint`, `npm run build`; Playwright/manual:
- Owner Customer Credits has `TIN`, `Company represented`, `Outstanding debt` headers;
  Dawit row shows outstanding 8,000.00 and the seeded TIN/company (after Task 10 edit).
- Supplier Credits shows the same column headers with supplier values.
- `/credits/customer?partyId=<Dawit id>` lists only Dawit rows and `Clear filter` restores all.
**Commit:** `feat(ui): add TIN, company, outstanding columns and party filter to credit ledgers`

---

## Task 12: Sales page — remaining stock, balance due, customer debt, credit-limit block

**Files:**
- Modify `Frontend/src/pages/Sales.jsx`
- Modify `Frontend/src/utils/saleForm.js` + `Frontend/src/utils/saleForm.test.js`

**12.1 Pure helper (`saleForm.js`)** — add and test:

```js
// Returns stock left (as a number in the product's unit) after the entered
// quantity, or null when quantity is not a valid positive amount or stock is
// unknown. Remaining can be fractional for meters.
export function remainingStockMilli(productQuantity, quantity, unit) { ... }
export function formatRemainingStock(productQuantity, quantity, unit) {
  // uses quantityToMilli on both, returns e.g. "7 pcs" via formatQuantityWithUnit,
  // or "—" when invalid
}
export function isCreditBlockedByDebt({ outstandingDebt, maxCustomerDebt, creditCents }) {
  return Number(creditCents) > 0 && Number(outstandingDebt) > Number(maxCustomerDebt);
}
```

Keep rounding in milli (same as `saleExceedsStock`): stock `quantityToMilli(productQuantity, unit)`
− entered `quantityToMilli(quantity, unit)`; null if either is null or entered ≤ 0; format
`quantityMilliToAmount` equivalent via existing money/units helpers.

Tests: product 10 pcs, qty 3 → `"7 pcs"`; qty 10 → `"0 pcs"`; qty 11 → negative remaining
(show `-1 pcs` or clamp to 0? Use `Math.max(0, stockMilli - qtyMilli)` → `"0 pcs"` since the
existing "Only X in stock" error covers overweight); invalid/empty qty → `"—"`; meter 2.5 −
1.25 → `1.25 mt`; `isCreditBlockedByDebt` true only when credit > 0 and debt > limit.

**12.2 `Sales.jsx` state/loading**
- `const [settings, setSettings] = useState({ maxCustomerDebt: 50000 });`
- `const [outstandingDebt, setOutstandingDebt] = useState(null);` (null = not loaded/unknown)
- Fetch settings + customer list + products on `openAddModal` (extend `Promise.all`):
  `requestJson(`${API_URL}/api/settings`)` → `setSettings({ maxCustomerDebt: Number(data?.maxCustomerDebt) || 0 })`
  (on failure keep 50000 default and toast error).
- When `customerId` changes to a registered id (> 0): fetch
  `${API_URL}/api/sale-credit/outstanding/${customerId}` with abort guard, set
  `outstandingDebt`; for empty/walk-in reset to null. Use a `useEffect` on `customerId`,
  only while the modal is open, with an AbortController cleanup. On failure set null and
  toast `Failed to load customer outstanding debt`.

**12.3 UI in sale modal**
- Under the Customer select, when a registered customer is selected and `outstandingDebt !== null`:
  - always show `Outstanding debt: {formatMoney(outstandingDebt)}`;
  - when `Number(outstandingDebt) > Number(settings.maxCustomerDebt)` show a warning line
    `Outstanding debt is above the {formatMoney(settings.maxCustomerDebt)} limit. Collect a payment before a new credit sale.`
    with error styling.
- Per product row (after the quantity/exceeds-stock messages): show
  `Remaining: {formatRemainingStock(product.productQuantity, item.quantity, unit)}` when the
  quantity is valid and > 0 (render `Remaining: —` otherwise is fine; plan: only render when
  `isValidQuantityForUnit(item.quantity, unit)` and `Number(item.quantity) > 0`).
- Under `Total: {formatMoney(totalSaleAmount)}` add
  `Balance due: {formatMoney(creditCents)}` (where `creditCents` is already
  `max(total - paid, 0)`; for cash/mobile the paid check requires exact total, so balance due
  is 0 when valid). Keep the existing Credit details section.
- Blocking: compute
  `const creditBlocked = isCreditBlockedByDebt({ outstandingDebt: outstandingDebt ?? 0, maxCustomerDebt: settings.maxCustomerDebt, creditCents });`
  - include `creditBlocked` in the Save sale button `disabled` and in `submitSale` early return;
  - show message `Outstanding debt exceeds the limit. Collect a payment before a new credit sale.`
    (reuse the warning text).
- Keep the server-side 409 behavior visible: `saleMutation.error` banner (and toast on
  failure) already surfaces the server message; ensure the form stays open on failure.

**Verify:** frontend `npm test`, `npm run lint`, `npm run build`; Playwright/manual:
- Choose a product and enter qty → line shows `Remaining: <n> pcs`.
- Select Dawit with 8,000.00 debt and limit 50,000 → debt shown, sale allowed.
- Set Settings limit to 5,000 in owner UI, reload Sales, select Dawit → debt warning and
  choosing `credit` with unpaid amount disables Save sale; cash sale for full total still
  saves.
**Commit:** `feat(ui): show stock left, balance due, customer debt and block over-limit credit sales`

---

## Task 13: Dashboard role filtering

**Files:**
- Modify `Frontend/src/pages/Dashboard.jsx`

**Changes:**
- `const { role } = useAuth(); const isOwner = role === "owner";`
- `const activeSections = isOwner ? SECTIONS : SECTIONS.filter((s) => s.key !== "supplierCredit" && s.key !== "totalPurchase");`
  Use `activeSections` in the fetch `map`, the `SECTIONS[index]` key lookup, and the
  failed-sections list so sales never calls `/api/purchase-credit/...` or
  `/api/purchase/todays-purchase-total` (both 403 for sales).
- Hide the `Today's purchases` summary tile and the Supplier credits panel (`viewAllTo="/credits/supplier"`, supplier rows table) when `!isOwner`.
- Keep low stock, customer credits, today's sales, and the `New sale` CTA for both roles.

**Verify:** frontend `npm test`, `npm run lint`, `npm run build`; as sales, Dashboard loads
with no 403 network errors and no supplier/purchase panels or links.
**Commit:** `feat(ui): hide purchase and supplier dashboard sections from sales`

---

## Task 14: Full verification, demo refresh, and push

1. Run the `/verify` gate:
   - Backend: `cd stm_shop\Backend; npm test` (all pass, including new tests).
   - Frontend: `cd stm_shop\Frontend; npm test; npm run lint; npm run build`.
   - Security scan: git-tracked/untracked diff contains no secrets; confirm `Backend/.env` and
     `Backend/ca.pem` remain untracked/ignored and are never printed.
   - `git status` / `git diff --stat`: ensure
     `docs/superpowers/plans/2026-12-19-v3.0.0.md` still shows only its pre-existing
     whitespace edit and was not staged/committed by us.
2. Local demo setup (not committed):
   - Apply local DB changes (Task 1 SQL) and re-run the temp reset/seed script so there are
     owner + sales logins, seeded TIN/company values for test customers/suppliers, and the
     50,000 default limit.
   - Restart the temp backend (clears login rate limit) and keep frontend 5173 running.
3. Playwright/manual end-to-end smoke for both roles:
   - Owner: sees all nav pages + Settings; Products shows purchasing price and can add/edit;
     Customers shows Add and editable fields; Customer Credits/Supplier Credits show the 3
     new columns; Outstanding credits button filters the ledger; Settings saves limit.
   - Sales: sidebar has Dashboard, Products, Sales, Customers, Customer Credits only;
     direct URL to `/Report`, `/Purchases`, `/Suppliers`, `/credits/supplier`, `/Settings`
     redirects to `/Dashboard`; Products has no purchasing price/Add/edit; Customers read-only
     with Outstanding credits button; Sales shows remaining stock, balance due, customer
     debt, and blocks over-limit credit sales; `/api/products` JSON has no
     `productPurchasingPrice`; `/api/supplier`, `/api/reports` return 403.
4. Confirm `Frontend/package.json` and `Backend/package.json` versions remain `3.0.0`.
5. Push branch only: `git push origin v3` (never merge to `main`, do not touch `origin/main`).
6. Report: branch, HEAD commit, test counts/coverage summary, what was verified locally,
   and any remaining cloud DB follow-up (still deferred while cloud DNS is unavailable).

---

## Self-Review Notes

- Roles are single-login-based; one `owner` account keeps existing credentials, a second
  `sales` account is created via `seedShopkeeper.js` with `SHOPKEEPER_ROLE=sales`.
- Owner-only page list matches the request: Report, Suppliers, Supplier Credits, Purchases,
  plus Settings (owner settings) and write access to Products/Customers.
- Sales page rule matches the answer "block credit sales only": the client disables and the
  server returns 409 only when `creditCents > 0` and `outstandingDebt > maxCustomerDebt`.
- Outstanding debt is computed from existing `sale_credit.saleCreditAmount` (already the
  remaining balance), so no new ledger table is needed.
- `pec` remains the DB/API unit code; only display labels switch to `pcs`.
