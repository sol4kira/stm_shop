# STM Shop Management

**Version 3.0.0** · **Live:** [stm-shop.vercel.app](https://stm-shop.vercel.app/)

A full-stack shop management system built for a real family retail business. It replaces paper records with one responsive app that tracks inventory, sales, purchases, and customer and supplier credit — with reports in the Ethiopian calendar.

Built as both a working tool and a hands-on project covering React, Node.js, Express, and MySQL.

---

## Features

- **Dashboard** — today's sales and purchases, outstanding customer and supplier credit, and quick actions
- **Products / Inventory** — full CRUD with search, sorting, unit-aware stock tracking (`ctn`, `pec`, `mt`), and modal forms
- **Customers & Suppliers** — add, edit, archive, and search records
- **Sales** — unit-aware multi-item sales with validation, payment status, and the permanent walk-in customer
- **Purchases** — record stock purchases with a purchase date, unit-aware lines, and inline creation of products and suppliers
- **Customer Credits** — credit sales, payments, payment dates, payment history, and remaining balance
- **Supplier Credits** — purchase credits, payments, payment dates, and running balances
- **Reports** — Daily, Weekly, and Monthly periods plus Ethiopian-year and custom-range filters that apply immediately, paginated details, and CSV export
- **Dates** — app-wide `DD/MM/YYYY` display, including payment dates, report ranges, and CSV exports
- **Responsive UI** — mobile drawer navigation, horizontally scrollable tables, and compact toolbars
- **Security** — one shared shopkeeper login, Argon2id password hashing, server-enforced account lock, HttpOnly session cookie, CSRF protection, rate limiting, CORS allowlist, Helmet headers, and request IDs

### What's new in 3.0.0

- One fixed unit per product: `ctn` (carton), `pec` (piece), or `mt` (meter). Meter quantities accept up to three decimals; carton and piece quantities stay whole. The unit locks once a product has purchase or sale history.
- Credit due dates are removed. Credit screens and reports show record dates and payment dates instead.
- Report periods are labeled Daily, Weekly, and Monthly. Ethiopian-year and custom-range filters apply immediately and close on selection, outside click, or Escape.
- Dates are displayed and exported as `DD/MM/YYYY`.
- Version 3 requires a clean database rebuild from `Backend/DataBase/schema.sql`. See [Upgrading from v2](#upgrading-from-v2).

---

## Tech Stack

| Layer      | Technology |
| ---------- | ---------- |
| Frontend   | React 19, Vite 8, CSS Modules, React Router 7 |
| Backend    | Node.js, Express 5 |
| Database   | MySQL 8.0.16+ / TiDB Cloud Starter (MySQL-compatible) via `mysql2` |
| Security   | Argon2id, Helmet, express-rate-limit, cookie-parser, CORS |
| Testing    | Node.js built-in test runner (`node --test`) |

---

## Project Structure

```text
stm_shop/
├── Backend/
│   ├── DataBase/
│   │   └── schema.sql         # Canonical schema: creates stm_shop and all tables
│   ├── Src/
│   │   ├── Config/            # Database, env validation, session store
│   │   ├── Controllers/       # Products, customers, suppliers, sales, purchases, credits, reports
│   │   ├── Middleware/        # Auth and CSRF
│   │   ├── Routes/            # Express routes
│   │   └── server.js          # API entry point
│   ├── scripts/
│   │   └── seedShopkeeper.js  # Creates/updates the shop login from env vars
│   ├── tests/
│   └── package.json
└── Frontend/
    ├── public/
    ├── src/
    │   ├── api/
    │   ├── components/
    │   ├── hooks/
    │   ├── pages/             # Dashboard, Products, Sales, Purchases, Credits, Reports, Login
    │   └── utils/
    ├── client.js
    └── package.json
```

---

## Getting Started

### Prerequisites

- Node.js 20 or 22 LTS
- MySQL 8.0.16+ locally, or a TiDB Cloud Starter instance
- Git

### 1. Clone the repository

```bash
git clone https://github.com/sol4kira/stm_shop.git
cd stm_shop
```

### 2. Set up the local v3 database

#### Upgrading from v2

Version 3 changes the schema: products gain a fixed unit and higher-precision quantities, credit tables store original/paid amounts, and all credit due-date columns and indexes are removed. A v2 database is not compatible with the v3 API.

Back up any data you need, then rebuild the database from the canonical v3 schema. Do not layer migrations on a v2 database; re-running `schema.sql` against an existing database fails on `CREATE TABLE` by design.

```bash
# Optional: back up existing local data before resetting.
mysqldump -u root -p stm_shop > stm_shop_v2_backup.sql

# Recreate an empty local database from the v3 schema.
mysql -u root -p -e "DROP DATABASE IF EXISTS stm_shop;"
mysql -u root -p < Backend/DataBase/schema.sql

# Verify all 15 tables were created.
mysql -u root -p -e "SHOW TABLES FROM stm_shop;"
```

For TiDB Cloud Starter, run the same `Backend/DataBase/schema.sql` against a fresh database in the SQL editor.

`schema.sql` creates the `stm_shop` database, all 15 tables, and the permanent walk-in customer row (id `0`). Ethiopian years are computed client-side, so there is no `ethiopian_year` table. The schema is safe to apply only once to an empty database.

### 3. Run the backend

```bash
cd Backend
npm install
```

Create `Backend/.env` (git-ignored):

```env
PORT=3000
db_Host=127.0.0.1
db_Port=3306
db_Database=stm_shop
db_Username=your_mysql_user
db_Password=your_mysql_password

# For TLS databases such as TiDB Cloud Starter: full PEM contents (not a file path)
# db_SSL_CA="-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"
# Keep CA material local and never commit it. Certificate files such as
# `Backend/ca.pem` are git-ignored; TLS verification stays enabled.

# Used by `npm run seed:shopkeeper`
SHOPKEEPER_USERNAME=keeper
SHOPKEEPER_PASSWORD=<at least 8 characters>
```

Create the shop login, then start the API:

```bash
npm run seed:shopkeeper    # inserts/updates the shopkeeper row with an Argon2id hash
npm start                  # http://localhost:3000
```

### 4. Run the frontend

```bash
cd Frontend
npm install
```

Create `Frontend/.env` (git-ignored):

```env
# Use / for local development through the Vite proxy.
# For production, use the API origin (for example https://your-api.onrender.com).
VITE_API_URL=/
```

Start the dev server:

```bash
npm run dev                # http://localhost:5173
```

The dev server proxies `/api` to `http://localhost:3000` by default. Override with `VITE_API_PROXY_TARGET` if needed.

### Tests and checks

```bash
# Backend
cd Backend && npm test

# Frontend
cd Frontend
npm test
npm run lint
npm run build
```

---

## Deployment

- **Frontend:** Vercel (root directory `Frontend`, build `npm run build`, output `dist`). Set `VITE_API_URL` to the deployed API origin at build time.
- **Backend:** Render free web service (root directory `Backend`, start `npm start`, health check path `/api/health`).
- **Database:** TiDB Cloud Starter (free, MySQL-compatible, TLS required). Rebuild existing v2 databases from `Backend/DataBase/schema.sql` before deploying v3; see [Upgrading from v2](#upgrading-from-v2).
- **Keep-alive:** ping `https://<backend-host>/api/health` every 10 minutes so the free Render service (and the serverless database) stay warm. The endpoint runs `SELECT 1` and returns `200 OK` or a generic `503`.

Backend production environment variables:

```env
NODE_ENV=production
FRONTEND_ORIGIN=https://stm-shop.vercel.app
COOKIE_SAME_SITE=none       # required when frontend and API are on different sites
TRUST_PROXY=1
db_Host=<tidb-host>
db_Port=4000
db_Database=stm_shop
db_Username=<instance-prefix>.root
db_Password=<tidb-password>
db_SSL_CA=<ISRG Root X1 PEM contents>
```

---

## API Overview

| Route | Description |
| ----- | ----------- |
| `/api/health` | Health check (`SELECT 1`, no auth) |
| `/api/auth/*` | Login, logout, lock, session (`me`), CSRF token |
| `/api/products` | Product CRUD |
| `/api/customer` | Customer CRUD |
| `/api/supplier` | Supplier CRUD |
| `/api/sales` | Sales records and creation |
| `/api/purchase` | Purchase records and creation |
| `/api/sale-credit` | Customer credit records and payments |
| `/api/purchase-credit` | Supplier credit records and payments |
| `/api/reports` | Report data and date range |

All routes except `/api/health` and `/api/auth/login` require an authenticated session. State-changing requests also require the CSRF token from `/api/auth/me`.

---

## Design

The UI uses a gold and charcoal theme with a responsive mobile layout.

| Use | Color |
| --- | ----- |
| Primary accent | `#F5A623` |
| Text / dark | `#1a1a1a` |
| Surface | `#fffaf0` |
| Dark panel | `#0e0e0f` |
| Border | `#e6dcc8` |
| Danger | `#c62828` |

---

## Lessons Learned

- MySQL rejects ISO dates with a `Z` suffix, so dates are formatted as `YYYY-MM-DD`.
- In Express, specific routes such as `/:creditId/payments` must be registered before generic `/:id` routes.
- Inside transactions, use the transaction connection, not the pool.
- Number vs. string comparisons caused repeated bugs, fixed with `parseFloat()`.
- Canonical schema only: apply `Backend/DataBase/schema.sql` to an empty database rather than layering migrations. Version 3 requires a fresh rebuild from v2.
- Never commit TLS certificate files such as `Backend/ca.pem`; keep CA material local and pass it through `db_SSL_CA`.

---

## Author

**Kirubel Solomon**  
Computer Science student, Hilcoe School of Computer Science

---

## License

This project is for personal and educational use.
