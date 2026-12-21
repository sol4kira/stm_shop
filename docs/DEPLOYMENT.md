# STM Shop Deployment Runbook

**Status:** local notes, not committed. Frontend Phase 5 fixes are complete; deployment is the next discussion.

Target architecture (Option B from `PLAN.md` §7):

```
Browser
  ├─ Frontend: Vercel static build (Vite, HTTPS)  ── VITE_API_URL=https://api.<domain>
  └─ API:      Caddy (443, auto TLS) → Node/Express 127.0.0.1:3000 → MySQL 127.0.0.1:3306
               on one always-free Linux VM (backend + DB co-located)
```

---

## 0. Decisions to settle before provisioning

1. **VM provider and region** (always-free ARM/x86, closest to the shop; confirm free IPv4 + disk + idle-reclaim policy).
2. **API hostname** — `api.<domain>` (recommended; needs a domain on Cloudflare/Namecheap/etc.).
3. **Frontend hostname** — prefer a custom domain `shop.<domain>` on Vercel instead of `*.vercel.app`.
   - `shop.<domain>` + `api.<domain>` are **same-site** (same registrable domain), so the session cookie can use `SameSite=Lax` and works in every browser.
   - With `*.vercel.app` the frontend is cross-site to `api.<domain>`, so the cookie must be `SameSite=None; Secure` (allowed, but Safari ITP and third-party-cookie blocking can bite).
4. **CORS origin** — `FRONTEND_ORIGIN` must exactly match the browser origin (scheme + host, no trailing slash). Multiple origins comma-separated.
5. **Secrets** — SSH key, MySQL `stm_app` password, `SHOPKEEPER_PASSWORD` (min 8 chars), backup storage credentials.

---

## 1. VM provisioning

1. Create the always-free instance (Ubuntu 22.04/24.04 LTS). Pick the closest region.
2. Create a non-root sudo user (`stm`), add your public key, disable password SSH (`PasswordAuthentication no`).
3. Firewall (`ufw`): allow `22/tcp`, `80/tcp`, `443/tcp` only. Do **not** open `3000` or `3306`.
4. Unattended security upgrades: `sudo apt install unattended-upgrades && sudo dpkg-reconfigure -plow unattended-upgrades`.
5. DNS: `A api.<domain> → <VM public IP>` (and `AAAA` if IPv6 is stable). Wait for propagation before starting Caddy.

---

## 2. MySQL (8.0.16+ required for CHECK constraints)

```bash
sudo apt install mysql-server
sudo mysql_secure_installation
```

Confirm version: `mysql --version` must be `8.0.16` or newer (8.0.46 tested locally).

Bind MySQL to localhost only (`/etc/mysql/mysql.conf.d/mysqld.cnf`):

```ini
bind-address = 127.0.0.1
```

Create DB, app user, schema:

> **v3.0.0 schema reset:** v3 is not an in-place migration from v2. Back up any data you need, then recreate an empty database from `Backend/DataBase/schema.sql` (drop the old `stm_shop` database first). The schema creates the database and all 15 tables itself, including the walk-in customer row. Never commit `Backend/ca.pem` or other CA material; pass a remote CA PEM through `db_SSL_CA` only.

```bash
# Optional for local v3 reset: back up, then drop the old v2 database.
mysqldump -u root -p stm_shop > stm_shop_v2_backup.sql
sudo mysql -e "DROP DATABASE IF EXISTS stm_shop;"

# schema has 15 tables and NO ethiopian_year table (Ethiopian years are computed client-side)
sudo mysql < Backend/DataBase/schema.sql

sudo mysql <<'SQL'
CREATE USER 'stm_app'@'127.0.0.1' IDENTIFIED BY '<strong-db-password>';
GRANT SELECT, INSERT, UPDATE, DELETE ON stm_shop.* TO 'stm_app'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
```

Verify: `mysql -h 127.0.0.1 -u stm_app -p stm_shop -e "SHOW TABLES;"` → 15 tables, no `ethiopian_year`.

Local Windows note: the `MYSQL80` service StartType is currently Manual; run `Set-Service MYSQL80 -StartupType Automatic` from an **elevated** PowerShell if the local DB should survive reboots.

---

## 3. Backend

Install Node LTS (20 or 22), then deploy `Backend/` to `/opt/stm-shop/Backend` (rsync or clone; `.env` stays on the server only):

```bash
cd /opt/stm-shop/Backend
# The committed Backend/package-lock.json is stale (missing argon2, helmet, etc.),
# so use `npm install` until a regenerated lockfile is committed. Switch to `npm ci` after that.
npm install --omit=dev
```

Create `/opt/stm-shop/Backend/.env` (owner `stm`, mode `600`):

```dotenv
NODE_ENV=production
PORT=3000
TRUST_PROXY=1

# Exact browser origin(s) of the Vercel frontend, comma-separated, no trailing slash
FRONTEND_ORIGIN=https://shop.<domain>

# Cookie: production defaults to SameSite=None when unset.
# Use `lax` if frontend and API share the same registrable domain (shop.<domain> + api.<domain>).
# `COOKIE_SAME_SITE=none` is required for *.vercel.app → api.<domain>.
# COOKIE_SAME_SITE=lax
COOKIE_SECURE=true

db_Host=127.0.0.1
db_Port=3306
db_Database=stm_shop
db_Username=stm_app
db_Password=<strong-db-password>

# Used only by `npm run seed:shopkeeper` (and for password rotation)
SHOPKEEPER_USERNAME=<login-name>
SHOPKEEPER_PASSWORD=<at-least-8-chars>
```

Seed the single shared shop account (stores an Argon2id hash; the plaintext lives only in `.env`):

```bash
cd /opt/stm-shop/Backend
npm run seed:shopkeeper
```

If a remote DB is ever used instead of loopback, supply `db_SSL_CA` (PEM, real verification) — without a CA the driver fails closed. Keep certificate files local; never commit `Backend/ca.pem` (git-ignored).

### systemd unit (`/etc/systemd/system/stm-backend.service`)

```ini
[Unit]
Description=STM Shop API
After=network.target mysql.service
Wants=mysql.service

[Service]
Type=simple
User=stm
WorkingDirectory=/opt/stm-shop/Backend
EnvironmentFile=/opt/stm-shop/Backend/.env
ExecStart=/usr/bin/node Src/server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/stm-shop/Backend

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now stm-backend
sudo journalctl -u stm-backend -f
```

Use the Node path from `which node` if it is not `/usr/bin/node` (nvm installs elsewhere). Startup fails with `Missing required environment variables: ...` (names only, never values) if a `db_*` value is blank.

### Caddy reverse proxy (`/etc/caddy/Caddyfile`)

```
api.<domain> {
    encode gzip
    reverse_proxy 127.0.0.1:3000
}
```

```bash
sudo apt install caddy
sudo systemctl reload caddy
```

Caddy obtains and renews the TLS certificate automatically and sends `X-Forwarded-For`/`X-Forwarded-Proto`; `TRUST_PROXY=1` lets Express and the rate limits see the real client IP. `helmet` sets the API security headers.

---

## 4. Frontend on Vercel

Vercel project settings:

| Setting | Value |
|---|---|
| Root Directory | `Frontend` |
| Framework Preset | Vite |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Env var (Production + Preview) | `VITE_API_URL=https://api.<domain>` |

Notes:

- `VITE_API_URL` is **required at build time**; `client.js` and `vite.config.js` both throw if it is missing or blank. `/` means same-origin (dev proxy or a Vercel rewrite); an absolute URL loses any trailing slash.
- `npm audit` is clean (react-router-dom upgraded to 7.18.8).
- Alternative without CORS: set `VITE_API_URL=/` and add a Vercel rewrite `/api/:path*` → `https://api.<domain>/api/:path*`. This makes the API same-origin to the browser (no third-party cookie issues) but needs the rewrite to forward cookies/headers; prefer the direct `VITE_API_URL` unless Safari cookie behavior becomes a problem.
- After changing `VITE_API_URL` or `FRONTEND_ORIGIN`, redeploy the frontend and restart `stm-backend`.

---

## 5. Post-deploy verification

```bash
# 1. Health over TLS must be 200 "OK"
curl -i https://api.<domain>/api/health

# 2. Protected route without session must be 401
curl -i https://api.<domain>/api/products

# 3. CORS preflight from the frontend origin must echo the origin with credentials
curl -i -X OPTIONS https://api.<domain>/api/auth/login \
  -H "Origin: https://shop.<domain>" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type"

# 4. Login sets an HttpOnly, Secure, SameSite cookie (use a temp cookie jar)
curl -i -c /tmp/stm.cookies -X POST https://api.<domain>/api/auth/login \
  -H "Origin: https://shop.<domain>" \
  -H "Content-Type: application/json" \
  --data '{"username":"<login-name>","password":"<password>"}'

# 5. Session + CSRF work end-to-end (the login response returns csrfToken)
curl -s -b /tmp/stm.cookies \
  -H "Origin: https://shop.<domain>" \
  https://api.<domain>/api/auth/me

# 6. A write without X-CSRF-Token must be rejected (403)
curl -i -b /tmp/stm.cookies -X POST https://api.<domain>/api/auth/lock \
  -H "Origin: https://shop.<domain>" \
  -H "Content-Type: application/json" --data '{}'

# 7. Delete the cookie jar
rm -f /tmp/stm.cookies
```

From outside the VM: ports `3000` and `3306` must be closed; only `22`, `80`, `443` are reachable.

Browser smoke test on the Vercel URL:
1. Visit `/` → redirected to `/login` when locked.
2. Sign in → lands on `/Dashboard` (no data fetched until **Load dashboard** is clicked).
3. Lock from the sidebar → URL becomes `/login` and the shell is gone.
4. Open a list page (Products/Sales/etc.) → placeholder state, data appears only after **Refresh**.
5. Record a sale / payment → button shows pending state, modal closes only on success; re-click does not duplicate.
6. Report → Ethiopian year picker loads years lazily, export downloads CSV, modal details paginate.
7. Reload while signed in → session is restored via `/api/auth/me` (CSRF token re-read into memory).

---

## 6. Operations

### Backups (nightly mysqldump, off-host, 30-day retention)

`/usr/local/bin/stm-backup.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT="/var/backups/stm-shop/stm_shop-${STAMP}.sql.gz"
install -d -m 700 /var/backups/stm-shop
mysqldump --single-transaction --routines --triggers --no-tablespaces \
  -h 127.0.0.1 -u stm_backup -p"${STM_BACKUP_DB_PASSWORD}" stm_shop | gzip > "${OUT}"
# Emails/ledgers must leave the VM — copy off-host (rclone/S3/etc.)
rclone copy "${OUT}" remote:stm-shop-backups/ --no-traverse
find /var/backups/stm-shop -name 'stm_shop-*.sql.gz' -mtime +30 -delete
```

Cron (as the backup user, secrets in a `chmod 600` env file, not the crontab line):

```
15 2 * * * . /etc/stm-backup.env && /usr/local/bin/stm-backup.sh >> /var/log/stm-backup.log 2>&1
```

Create a read-only backup MySQL user (`stm_backup` with `SELECT, LOCK TABLES, SHOW VIEW, TRIGGER, EVENT, PROCESS` on `stm_shop.*`, host `127.0.0.1`).

**Restore test (required — do it once before relying on the ledger):**

```bash
mysql -e "DROP DATABASE IF EXISTS stm_shop_restore; CREATE DATABASE stm_shop_restore;"
gunzip -c /var/backups/stm-shop/stm_shop-<stamp>.sql.gz | mysql stm_shop_restore
mysql stm_shop_restore -e "SHOW TABLES; SELECT COUNT(*) FROM shopkeeper; SELECT COUNT(*) FROM sale;"
mysql -e "DROP DATABASE stm_shop_restore;"
```

### Uptime alert

Create a free uptime monitor (UptimeRobot/Better Stack/Healthchecks.io) on `https://api.<domain>/api/health`, expecting HTTP 200 and body `OK`, with an alert to phone/email. The endpoint runs `SELECT 1`, so a DB outage returns 503 and alerts before the cashier sees a broken screen.

### Logs

`journalctl -u stm-backend` shows morgan request lines (`METHOD URL status length - ms`) plus errors tagged with `requestId=<uuid>`. The same id is returned in the `X-Request-Id` response header — use it to trace a support ticket. Request bodies and secrets are never logged.

### Credential rotation

- **Shopkeeper password:** update `SHOPKEEPER_PASSWORD` in `.env`, run `npm run seed:shopkeeper`, restart the service, and sign out other sessions by locking (or `DELETE FROM session;`).
- **MySQL app password:** `ALTER USER 'stm_app'@'127.0.0.1' IDENTIFIED BY '<new>';`, update `.env`, restart `stm-backend`.
- **Compromised session:** delete the row from `session` (or lock from the sidebar) — the cookie is useless once its SHA-256 `tokenHash` row is gone.

### Failure playbook

| Symptom | First check | Recovery |
|---|---|---|
| `/api/health` → 503 | `systemctl status mysql`, `journalctl -u stm-backend` | Restart MySQL; if corrupt, restore latest dump per restore test |
| Frontend loads but API calls fail | Browser console for CORS / mixed content; Vercel env `VITE_API_URL` | Fix `FRONTEND_ORIGIN` or rebuild with the right `VITE_API_URL` |
| Login succeeds but immediately 401 | Cookie `SameSite`/`Secure` flags vs frontend/API domains | Set `COOKIE_SAME_SITE` to `lax` (same-site custom domains) or `none` (`*.vercel.app`) and ensure both are HTTPS |
| 429 on login | Five failed attempts lock the username for 15 minutes; login IP limit 10/15 min | Wait, or restart the service to clear in-memory counters |
| VM reboot takes app down | `systemctl is-enabled stm-backend mysql` | Enable boot-start; verify `Restart=always` |
| Free tier reclaims instance | Uptime alert + provider notices | Restore dump on a fresh instance using this runbook |

---

## 7. Ready-state summary (local)

- Backend tests: 90/90 pass; `npm audit --omit=dev`: 0 vulnerabilities.
- Frontend tests: 51/51 pass; `npm run lint` clean; `npm run build` succeeds (chunk-size warning only); `npm audit`: 0 vulnerabilities.
- `Frontend/.env` exists locally (gitignored) with `VITE_API_URL=/`; `Frontend/.env.example` documents required vars.
- Not committed on purpose: `docs/`, `SECURITY_REVIEW.md`, `Backend/package-lock.json`.
