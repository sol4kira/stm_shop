# STM Shop Management

**Version 2.0.0** · **Live:** [stm-shop.vercel.app](https://stm-shop.vercel.app/)

A full-stack shop management system built for a real family retail business. It replaces paper records with one responsive app that tracks inventory, sales, purchases, and customer and supplier credit — with reports in the Ethiopian calendar.

Built as both a working tool and a hands-on project covering React, Node.js, Express, and MySQL.

---

## Features

- **Dashboard** — today's sales and purchases, credit deadlines, and quick actions
- **Products / Inventory** — full CRUD with search, sorting, stock tracking, and modal forms
- **Customers & Suppliers** — add, edit, archive, and search records
- **Sales** — multi-item sales with validation, payment status, and the permanent walk-in customer
- **Purchases** — record stock purchases with inline creation of products and suppliers
- **Customer Credits** — credit sales, payments, payment history, and remaining balance
- **Supplier Credits** — purchase credits, payments, and running balances
- **Reports** — filters, Ethiopian-year selector (computed client-side), paginated details, and CSV export
- **Responsive UI** — mobile drawer navigation, horizontally scrollable tables, and compact toolbars
- **Security** — one shared shopkeeper login, Argon2id password hashing, server-enforced account lock, HttpOnly session cookie, CSRF protection, rate limiting, CORS allowlist, Helmet headers, and request IDs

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

### 2. Set up the database

Import the canonical schema into an empty MySQL 8.0.16+ (or TiDB) server:

```bash
mysql -u root -p < Backend/DataBase/schema.sql
```

`schema.sql` creates the `stm_shop` database, all tables, the permanent walk-in customer row (id `0`), and is safe to apply only once to an empty database.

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
# Copy/import the CA certificate locally when needed. Never commit certificate
# files such as `Backend/ca.pem` (git-ignored).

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
- **Database:** TiDB Cloud Starter (free, MySQL-compatible, TLS required).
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
- Canonical schema only: apply `Backend/DataBase/schema.sql` to an empty database rather than layering migrations.

---

## Author

**Kirubel Solomon**  
Computer Science student, Hilcoe School of Computer Science

---

## License

This project is for personal and educational use.
