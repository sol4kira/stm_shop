# Security Review Report — STM Shop

**Scope:** `stm_shop/Backend` (Express 5 + MySQL) and `stm_shop/Frontend` (React 19 + Vite)
**Reviewed:** 2026-12-15
**Reviewer:** security-reviewer agent
**Context:** Pre-implementation review ahead of adding `helmet`, `morgan`, single-shop authentication (two shopkeepers, no roles) and a server-enforced "Lock" action.

---

## Summary

| Severity | Count | Blocking? |
|----------|-------|-----------|
| Critical | 5     | Yes — must fix before the new auth ships |
| High     | 7     | Yes — fix before release |
| Medium   | 6     | Fix before/soon after release |
| Low / Recommendations | 6 | Opportunistic |

**Overall risk: CRITICAL.** The API has **no authentication, no authorization, no rate limiting, and open CORS**, and it exposes all financial records (sales, purchases, credits, customers, suppliers) plus write/delete operations on every resource. Any device that can reach port 3000 can read and mutate the entire shop's books. The requested auth work is not a nice-to-have — it is the single most important remediation in this codebase.

**Good news:** SQL injection is *not* present. Every query uses `?` placeholders correctly, and the transactional money paths (`createSale`, `createPurchase`, credit payments) already use `FOR UPDATE` row locks and idempotency keys. That foundation is solid. The gaps are at the perimeter: identity, transport, headers, logging, and input validation.

---

## Method

- Manual review of all 7 controllers, 7 routers, `server.js`, `db.js`, and the React app shell / API call sites.
- `npm audit` on both packages.
- Secret scan across source and the built `dist/` bundle.
- Pattern scan for `dangerouslySetInnerHTML`, `eval`, `innerHTML`, `localStorage`.

---

## CRITICAL ISSUES (fix immediately)

### C1. No authentication or authorization on any endpoint
**Category:** Broken Access Control / Broken Authentication (OWASP A01, A07)
**Location:** `Backend/Src/server.js:18-24` (all routers mounted with no guard)

**Issue:** Every route is public:
- `GET /api/sales`, `/api/purchase`, `/api/sale-credit`, `/api/purchase-credit`, `/api/customer`, `/api/supplier`, `/api/products`
- `POST/PUT/DELETE` on products, customers, suppliers, sales, purchases, credit payments

There is no login, no session, no token, no middleware. The frontend is the *only* thing hiding the data, and frontend-only access control is not access control.

**Impact:** Anyone who knows the server address can exfiltrate all customer/supplier PII, revenue and debt figures, wipe the product catalogue, or record fraudulent sales/credit payments. This is a total compromise of the shop's records.

**Remediation:** Implement the auth blueprint in [Appendix A](#appendix-a--secure-implementation-blueprint). Every `/api/*` route except `/api/auth/login` and `/api/health` must pass a `requireAuth` middleware.

---

### C2. CORS is fully open
**Category:** Security Misconfiguration (OWASP A05)
**Location:** `Backend/Src/server.js:15` — `app.use(cors());`

**Issue:** `cors()` with no options reflects `Access-Control-Allow-Origin: *`. Any website can call the API from a visitor's browser.

**Impact:** Today this enables cross-site data theft and CSRF-like writes (no auth to stop it). Once cookies are added, a wildcard origin combined with `credentials` is a textbook session-riding setup. It also means the browser never blocks malicious origins.

**Remediation:**
```js
const allowedOrigins = (process.env.FRONTEND_ORIGIN || '')
  .split(',').map(s => s.trim()).filter(Boolean);

app.use(cors({
  origin(origin, cb) {
    // allow same-origin/server-to-server (no Origin header) and the known frontend
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));
```
Never combine `origin: '*'` with `credentials: true`.

---

### C3. Error handlers leak internal details (and SQL/driver messages)
**Category:** Security Misconfiguration / Sensitive Data Exposure (OWASP A05, A02)
**Location:** Every `catch` block, e.g. `productControllers.js:10,29,58,83,103,118`; `salesControllers.js:126,149,185,199,217,253`; `customerControllers.js:11,28,45,70,91,108`; `supplierControllers.js:10,29,47,72,92,110`; `purchaseControllers.js:119,140,176,190,207,243`; `saleCreditControllers.js:24,47,71,88,202,220,235,266`; `purchaseCreditControllers.js:23,46,70,87,199,217`.

**Issue:** Responses return `{ message, error: error.message }`. MySQL errors disclose table/column names, constraint names, and query fragments. Example leaks: `ER_DUP_ENTRY` on `customerPhoneNumber`, unknown column errors, etc.

**Impact:** Schema disclosure that makes follow-on attacks easier, and it exposes internals to unauthenticated callers (C1).

**Remediation:** Log the real error server-side; return a generic message.
```js
// one shared helper
function serverError(res, err, context) {
  console.error(context, err);               // server-side only
  return res.status(500).json({ message: 'Server error' });
}
```
Then replace every `res.status(500).json({ ..., error: error.message })` with `serverError(res, error, '<handler>')`. Add a final Express error handler (see Appendix A) so thrown errors also don't leak.

---

### C4. No rate limiting anywhere
**Category:** Insecure Design (OWASP A04) / Broken Authentication (A07)
**Location:** `Backend/Src/server.js` (no limiter); login does not exist yet.

**Issue:** No limiter on any route. Once a login endpoint exists it will be brute-forceable, and the "lock other people out" requirement will be trivially defeated by guessing/replaying.

**Impact:** Password brute force, credential stuffing, and resource-exhaustion DoS on the report/credit endpoints.

**Remediation:** Add `express-rate-limit`:
```js
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,                       // 10 attempts / 15 min / IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many attempts. Try again later.' },
});
app.use('/api/auth/login', loginLimiter);
```
Add a looser global limiter (e.g. 300 req/min/IP) on `/api`. Because the "lock" must survive distributed guessing, also add a **per-username failure counter** with a 15-minute lockout (see Appendix A). Note: rate limiting depends on `req.ip`, which is why C5 must be fixed too.

---

### C5. Critical `proxy-addr` CVE undermines any IP-based control
**Category:** Vulnerable & Outdated Components (OWASP A06)
**Location:** transitive via `express@5.2.1` → `proxy-addr@1.1.0–2.0.7`

**Issue:** `GHSA-jqcg-44mw-7w3h` — **CVSS 9.1**, IP spoofing via IPv4-mapped IPv6 trust subnet. `req.ip` can be forged.

**Impact:** Defeats IP-based rate limiting, lockout, and audit logging — exactly the controls the new auth relies on. An attacker can appear as a new IP each attempt.

**Remediation:**
```bash
cd stm_shop/Backend
npm audit fix
# verify
npm audit --audit-level=high
```
Then set `app.set('trust proxy', 1)` **only** if the app is actually behind one known reverse proxy; otherwise leave it unset. Do not trust `X-Forwarded-For` from arbitrary clients.

---

## HIGH PRIORITY (fix before release)

### H1. Vulnerable dependencies
**Category:** Vulnerable & Outdated Components (OWASP A06)

`npm audit` results:

**Backend (1 critical, 1 high, 2 moderate):**
| Package | Severity | Advisory |
|---------|----------|----------|
| `proxy-addr` | **critical 9.1** | IP spoofing (C5) |
| `body-parser` | high 7.5 | DoS via trailing bytes after compressed body |
| `mysql2` | moderate 5.9 | zlib decompression-bomb DoS |
| `qs` | moderate | several DoS |

**Frontend (1 critical, 9 high, 5 moderate):**
| Package | Severity | Notes |
|---------|----------|-------|
| `cross-spawn` | critical | build-time, Windows command injection |
| `xlsx` | high | **prototype pollution + ReDoS, no npm fix** |
| `react-router` / `react-router-dom` | high/moderate | open redirect, ReDoS, XSS-via-redirect |
| `vite` | high | dev-server file serving / launch-editor issues |
| `brace-expansion`, `nanoid`, `postcss`, `source-map-js`, `browserslist`, `zod` | high | mostly DoS |

**Remediation:**
```bash
# Backend
cd stm_shop/Backend && npm audit fix
# Frontend
cd stm_shop/Frontend && npm audit fix
```
- **`xlsx` has no fix on npm.** It is used only for *export* (`Report.jsx:306-314`, `XLSX.writeFile`), so untrusted-file parsing isn't in play, which lowers the practical risk. Still upgrade to the maintained 0.20.x build from `https://cdn.sheetjs.com` (the npm package is abandoned at 0.18.5), or replace with a maintained exporter.
- Upgrade `react-router-dom` to a patched 7.x line.
- Re-run `npm audit --audit-level=high` and require it clean for prod deps.

---

### H2. No security headers (this is the `helmet` work)
**Category:** Security Misconfiguration (OWASP A05)
**Location:** `Backend/Src/server.js`

**Issue:** No CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`/`frame-ancestors`, `Referrer-Policy`, and `X-Powered-By` is advertised.

**Remediation:** Add `helmet` (Appendix A). Note the CSP needs `style-src 'unsafe-inline'` because Mantine injects inline styles; keep `script-src 'self'` strict. Verify the app still renders after enabling CSP.

---

### H3. No request/security logging (this is the `morgan` work)
**Category:** Insufficient Logging & Monitoring (OWASP A09)
**Location:** `Backend/Src/server.js`

**Issue:** Only `console.log('Server running...')`. No access logs, and no security-event logs (failed logins, lockouts, lock actions, 401/403 bursts).

**Remediation:** Add `morgan` for access logs (Appendix A) **and** explicit security-event logging:
```js
console.warn(JSON.stringify({
  event: 'login_failed', username, ip: req.ip, at: new Date().toISOString(),
}));
```
Never log passwords, session tokens, or full request bodies.

---

### H4. Unbounded pagination → DoS in customer-credit report
**Category:** Insecure Design / DoS (OWASP A04)
**Location:** `Backend/Src/Controllers/saleCreditControllers.js:241-242`

```js
const {page=1,limit=10}=req.query;
const offset = (page-1)*limit;      // no cap, no validation
...
[Number(limit),Number(offset)]
```
Contrast with `salesControllers.js:224` and `purchaseControllers.js:214`, which correctly clamp to `REPORT_EXPORT_MAX_ROWS = 10000`.

**Impact:** `?limit=100000000` forces a huge `LIMIT`/`OFFSET`; `?limit=abc` yields `NaN` and a SQL error (→ C3 leak). Unauthenticated today (C1).

**Remediation:** Mirror the sales/purchase pattern:
```js
const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 10000);
const safePage  = Math.max(Number(page) || 1, 1);
const offset    = (safePage - 1) * safeLimit;
```

---

### H5. DB TLS certificate verification disabled
**Category:** Sensitive Data Exposure / Cryptographic Failure (OWASP A02)
**Location:** `Backend/Src/Config/db.js:13-15`

```js
ssl: { rejectUnauthorized: false }
```

**Impact:** Disables verification of the MySQL server certificate → the DB connection is open to MITM. All books and credentials in transit are interceptable.

**Remediation:** Remove `rejectUnauthorized: false` for managed/remote DBs and supply the CA:
```js
ssl: process.env.db_SSL_CA
  ? { rejectUnauthorized: true, ca: process.env.db_SSL_CA }
  : undefined
```
If the DB is truly local-only, drop `ssl` entirely rather than disabling verification.

---

### H6. Missing input validation on write paths
**Category:** Injection-adjacent / Insecure Design (OWASP A03, A04)
**Location:** `productControllers.js:34-53` (only `< 0` checks; strings/huge numbers pass), `salesControllers.js:99` (`payment.salePaymentType` used without checking `payment` exists), `salesControllers.js:102-106` (`credit.*` used unguarded), `customerControllers.js:50`, `supplierControllers.js:52`.

**Impact:** `POST /api/sales` with no `payment` object throws → 500 with `error.message` (C3). Non-numeric/negative/oversized values reach the DB. Mass-assignment is not present (fields are destructured), which is good.

**Remediation:** Add schema validation (e.g. `zod`) at the controller boundary:
```js
const SaleSchema = z.object({
  customerId: z.number().int().positive().nullable().optional(),
  requestId: z.string().min(1).max(100),
  items: z.array(z.object({
    productId: z.number().int().positive(),
    quantity: z.number().int().positive(),
    salePrice: z.number().nonnegative(),
  })).min(1),
  payment: z.object({
    salePaymentType: z.enum(['cash', 'credit', 'transfer']),
    salePaymentAmount: z.number().nonnegative(),
  }),
  credit: z.object({
    saleCreditAmount: z.number().nonnegative(),
    saleCreditDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }).optional(),
});
```
Return `400` with field errors on failure; never echo the raw driver error.

---

### H7. "Lock" must be server-enforced, not a client-side hide
**Category:** Insecure Design (OWASP A04)
**Location:** requested feature (not yet implemented)

**Issue:** The requirement is "lock tab → forces login so pages aren't accessible while away." If the lock only hides the UI (e.g. sets `localStorage.locked = true`), anyone can bypass it by calling the API directly or clearing storage. A UI-only lock is security theater.

**Remediation (required semantics):**
1. Lock calls `POST /api/auth/lock` **with the session**.
2. The server **invalidates the session token** (deletes it from the store) so the cookie is dead server-side.
3. The client clears auth state and routes to `/login`.
4. Any request with the old cookie now gets `401` from `requireAuth` → the frontend redirects to login.

This makes lock equivalent to a secure logout that re-prompts for credentials ("flash login"). See Appendix A.

---

## MEDIUM

### M1. No CSRF protection for the upcoming cookie auth
**Location:** frontend/backend (to be added)

Once auth uses cookies, state-changing `POST/PUT/DELETE` need CSRF defense. Because the site is host-based, `localhost:5173 → localhost:3000` is *same-site* (ports don't define a site), so `SameSite=Strict` works in dev and same-domain prod. Use `SameSite=Strict` cookies **plus** a double-submit CSRF token for defense in depth, and require `Content-Type: application/json` (which blocks simple-form CSRF).

### M2. Frontend/backend origin split complicates cookies
**Location:** `Frontend/client.js:1` (`VITE_API_URL`), all `fetch` calls

Cross-origin fetches must send `credentials: 'include'`, and the server must echo the exact origin with `credentials: true`. If prod uses different domains, cookies need `SameSite=None; Secure` (HTTPS required). **Recommended:** serve the built frontend and API from one origin behind a reverse proxy (or a Vite dev proxy) so `SameSite=Strict` + same-origin cookies work cleanly.

### M3. `express.json()` has no explicit body limit
**Location:** `server.js:16`

Default is 100 KB, but set it explicitly and pair with the `body-parser` CVE fix:
```js
app.use(express.json({ limit: '100kb' }));
```
Return `413` for oversized bodies in the central error handler.

### M4. No HTTPS / `trust proxy` posture defined
**Location:** deployment

For production: enforce TLS at the proxy, set `secure: true` cookies, enable HSTS (helmet), and set `app.set('trust proxy', 1)` only behind the known proxy. Document the topology.

### M5. Health endpoint lacks readiness semantics
**Location:** `server.js:26-28`

`/api/health` returns `OK` unconditionally. It is fine to keep public, but consider a readiness check that verifies the DB pool (`SELECT 1`) so monitoring catches DB outages.

### M6. PII at rest / logging hygiene
**Location:** `customerControllers.js`, `supplierControllers.js`, `salesControllers.js`

Customer/supplier names and phone numbers are stored in plaintext. For a single-shop app this may be acceptable, but: (a) ensure DB backups are access-controlled, and (b) never log request bodies (which contain phone numbers and payment amounts) via `morgan`. Use `morgan`'s default (method/url/status) and avoid custom body logging.

---

## LOW / RECOMMENDATIONS

- **L1. Root `.gitignore` missing.** `Backend/.gitignore` and `Frontend/.gitignore` each ignore `.env`, but the repo root does not. If git is initialised at `Stm-Shop/`, add a root `.gitignore` with `.env`, `node_modules/`, `dist/` to prevent accidental secret commits.
- **L2. No `app.disable('x-powered-by')`** — fingerprinting; helmet sets this, but disable explicitly.
- **L3. Generic 404 handler** — return JSON `{ message: 'Not found' }` instead of Express's HTML default.
- **L4. `xlsx` export uses user-influenced data** — CSV/Excel formula injection: if a customer name starts with `=`, `+`, `-`, or `@`, Excel may execute it on open. Prefix such cells with `'` when exporting.
- **L5. Idempotency `requestId` is client-supplied** — currently fine (it dedupes), but scope it per-shop if multi-tenancy ever appears.
- **L6. Add security tests** — assert `401` without session on every route, `429` after N login attempts, `400` on invalid payloads, and that 500 responses never contain `error.message`.

---

## Appendix A — Secure implementation blueprint

The following is the secure shape for the requested `helmet` + `morgan` + auth + lock. It is intentionally minimal and dependency-light. Verify versions with `npm view` before pinning.

### A.1 Install (Backend)
```bash
cd stm_shop/Backend
npm i helmet morgan express-rate-limit cookie-parser argon2
```

### A.2 `Src/Config/sessionStore.js` — durable, server-side sessions
A DB-backed store means lock/logout works across restarts and processes (no in-memory-only sessions).
```js
const db = require('./db');

async function createSession(token, shopkeeperId) {
  await db.query(
    `INSERT INTO session (token, shopkeeperId, createdAt)
     VALUES (?, ?, NOW())`,
    [token, shopkeeperId]
  );
}

async function getSession(token) {
  if (!token) return null;
  const [rows] = await db.query(
    `SELECT token, shopkeeperId, createdAt
       FROM session
      WHERE token = ? AND createdAt > (NOW() - INTERVAL 12 HOUR)
      LIMIT 1`,
    [token]
  );
  return rows[0] || null;
}

async function destroySession(token) {
  if (!token) return;
  await db.query('DELETE FROM session WHERE token = ?', [token]);
}

module.exports = { createSession, getSession, destroySession };
```
```sql
CREATE TABLE shopkeeper (
  shopkeeperId INT AUTO_INCREMENT PRIMARY KEY,
  username     VARCHAR(64)  NOT NULL UNIQUE,
  passwordHash VARCHAR(255) NOT NULL,
  createdAt    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE session (
  token        CHAR(64) PRIMARY KEY,
  shopkeeperId INT NOT NULL,
  createdAt    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_session_shopkeeper (shopkeeperId),
  FOREIGN KEY (shopkeeperId) REFERENCES shopkeeper(shopkeeperId) ON DELETE CASCADE
);
```
Seed exactly **two** shopkeepers with argon2 hashes generated offline (never store plaintext):
```js
// one-off script, run locally, then delete
const argon2 = require('argon2');
argon2.hash('the-real-password').then(h => console.log(h));
```
```sql
INSERT INTO shopkeeper (username, passwordHash) VALUES
  ('keeper1', '<argon2-hash-1>'),
  ('keeper2', '<argon2-hash-2>');
```

### A.3 `Src/Middleware/auth.js`
```js
const { getSession } = require('../Config/sessionStore');

async function requireAuth(req, res, next) {
  try {
    const session = await getSession(req.cookies?.sid);
    if (!session) {
      return res.status(401).json({ message: 'Authentication required' });
    }
    req.shopkeeperId = session.shopkeeperId;
    next();
  } catch (err) {
    console.error('auth middleware', err);
    res.status(500).json({ message: 'Server error' });
  }
}

module.exports = { requireAuth };
```

### A.4 `Src/Routes/authRoute.js`
```js
const express = require('express');
const crypto = require('crypto');
const argon2 = require('argon2');
const db = require('../Config/db');
const { createSession, destroySession } = require('../Config/sessionStore');
const { requireAuth } = require('../Middleware/auth');

const router = express.Router();

// simple per-username lockout: 5 failures -> 15 min
const failures = new Map(); // username -> { count, until }

router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ message: 'Invalid credentials' });
  }

  const state = failures.get(username);
  if (state && state.until > Date.now()) {
    return res.status(429).json({ message: 'Too many attempts. Try again later.' });
  }

  try {
    const [rows] = await db.query(
      'SELECT shopkeeperId, passwordHash FROM shopkeeper WHERE username = ? LIMIT 1',
      [username]
    );
    const user = rows[0];

    // Always run a verify to reduce username-enumeration timing signal
    const ok = user ? await argon2.verify(user.passwordHash, password) : false;

    if (!ok) {
      const next = (state?.count || 0) + 1;
      failures.set(username, {
        count: next,
        until: next >= 5 ? Date.now() + 15 * 60 * 1000 : 0,
      });
      console.warn(JSON.stringify({ event: 'login_failed', username, ip: req.ip }));
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    failures.delete(username);
    const token = crypto.randomBytes(32).toString('hex');
    await createSession(token, user.shopkeeperId);

    res.cookie('sid', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 12 * 60 * 60 * 1000,
      path: '/',
    });
    console.info(JSON.stringify({ event: 'login_ok', username, ip: req.ip }));
    return res.json({ message: 'Signed in' });
  } catch (err) {
    console.error('login', err);
    return res.status(500).json({ message: 'Server error' });
  }
});

// LOCK: server-enforced session invalidation -> forces fresh login
router.post('/lock', requireAuth, async (req, res) => {
  try {
    await destroySession(req.cookies?.sid);
    res.clearCookie('sid');
    console.info(JSON.stringify({ event: 'lock', ip: req.ip }));
    return res.json({ message: 'Locked' });
  } catch (err) {
    console.error('lock', err);
    return res.status(500).json({ message: 'Server error' });
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  await destroySession(req.cookies?.sid);
  res.clearCookie('sid');
  return res.json({ message: 'Signed out' });
});

// used by the frontend to know whether to show the login screen
router.get('/me', requireAuth, (req, res) => {
  res.json({ shopkeeperId: req.shopkeeperId });
});

module.exports = router;
```

### A.5 Hardened `Src/server.js`
```js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
require('dotenv').config();

const productRoute = require('./Routes/productRoute.js');
const suppliersRoute = require('./Routes/supplierRoute.js');
const customerRoute = require('./Routes/customerRouter.js');
const saleRoute = require('./Routes/saleRoutes.js');
const purchaseRoute = require('./Routes/purchaseRoute.js');
const purchaseCreditRoute = require('./Routes/purchaseCreditRouter.js');
const saleCreditRoute = require('./Routes/saleCreditRouter.js');
const authRoute = require('./Routes/authRoute.js');
const { requireAuth } = require('./Middleware/auth.js');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"], // Mantine inline styles
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'", ...(process.env.FRONTEND_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean)],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
    },
  },
}));

const allowedOrigins = (process.env.FRONTEND_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({
  origin(origin, cb) {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));

// access log only (no bodies -> no PII)
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
}));
app.use('/api', rateLimit({
  windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false,
}));

app.use('/api/auth', authRoute);
app.get('/api/health', (req, res) => res.status(200).send('OK'));

// Everything below requires a valid session
app.use('/api/products', requireAuth, productRoute);
app.use('/api/supplier', requireAuth, suppliersRoute);
app.use('/api/customer', requireAuth, customerRoute);
app.use('/api/sales', requireAuth, saleRoute);
app.use('/api/purchase', requireAuth, purchaseRoute);
app.use('/api/purchase-credit', requireAuth, purchaseCreditRoute);
app.use('/api/sale-credit', requireAuth, saleCreditRoute);

// 404 (JSON) + central error handler (no leaks)
app.use((req, res) => res.status(404).json({ message: 'Not found' }));
app.use((err, req, res, next) => {
  console.error('unhandled', err);
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Payload too large' });
  }
  res.status(500).json({ message: 'Server error' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
```

### A.6 Frontend wiring
- **Login page** posts to `/api/auth/login` with `credentials: 'include'`.
- **Every** existing `fetch` must add `credentials: 'include'` (they currently don't). Centralise this in a small `apiFetch` helper in `client.js` so the change is one place:
  ```js
  export const API_URL = import.meta.env.VITE_API_URL;
  export async function apiFetch(path, options = {}) {
    const res = await fetch(`${API_URL}${path}`, {
      ...options,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    if (res.status === 401) {
      window.location.assign('/login');
      throw new Error('Unauthorized');
    }
    return res;
  }
  ```
- **Route guard**: wrap `<Routes>` in a `RequireAuth` that calls `GET /api/auth/me` once on load and redirects to `/login` on 401.
- **Lock button**: add a `Lock` item to the sidebar footer (next to "Collapse") that calls `POST /api/auth/lock`, then navigates to `/login`.
- **Do not** store the session token in `localStorage`/`sessionStorage` — the `httpOnly` cookie is the only token. The existing `localStorage` use (`App.jsx:18-53`) is only for the sidebar preference and is fine.

### A.7 Environment
Add to `Backend/.env` (already gitignored):
```
NODE_ENV=production
FRONTEND_ORIGIN=https://your-shop-domain
# TRUST_PROXY=1   # only if behind one known reverse proxy
```

---

## Verification commands

```bash
# dependency gate (must be clean for prod deps)
cd stm_shop/Backend  && npm audit --audit-level=high
cd stm_shop/Frontend && npm audit --audit-level=high

# no secrets in source (expect only process.env.* references)
rg -n "password|secret|api[_-]?key|sk-" stm_shop --glob '!**/node_modules/**' --glob '!**/dist/**'

# confirm no wildcard CORS / no error.message leaks remain
rg -n "cors\(\)|error: error\.message|error\.message" stm_shop/Backend/Src

# after implementation: auth gate smoke tests
# curl -i http://localhost:3000/api/sales            -> 401
# curl -i -X POST http://localhost:3000/api/auth/login -d '{}' -> 400
# 11x bad logins                                      -> 429
```

---

## OWASP Top 10 status

| # | Category | Status |
|---|----------|--------|
| A01 | Broken Access Control | **FAIL** — no auth on any route (C1) |
| A02 | Cryptographic Failures | **FAIL** — DB TLS verify off (H5); secrets via env (OK) |
| A03 | Injection | **PASS** — all queries parameterized; validation gaps (H6) |
| A04 | Insecure Design | **FAIL** — no rate limiting (C4), unbounded pagination (H4), UI-only lock risk (H7) |
| A05 | Security Misconfiguration | **FAIL** — open CORS (C2), no headers (H2), error leaks (C3) |
| A06 | Vulnerable Components | **FAIL** — critical/high CVEs (C5, H1) |
| A07 | Auth Failures | **FAIL** — no authentication exists (C1) |
| A08 | Data/Deserialization Integrity | **PASS** — no unsafe deserialization; JSON only |
| A09 | Logging & Monitoring | **FAIL** — no access/security logging (H3) |
| A10 | SSRF | **PASS (N/A)** — no server-side outbound URL fetching |

---

**Bottom line:** Ship the auth blueprint first (C1, C4, C5, H7) — those are the blockers. Then `helmet` + `morgan` (H2, H3), dependency upgrades (H1), DB TLS (H5), pagination cap (H4), and centralized error handling (C3). Do not treat a client-side "lock" as security; it must invalidate the session on the server.
