const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const cookieParser = require('cookie-parser');
require('dotenv').config({ quiet: true });

const authRoute = require('./Routes/authRoute.js');
const productRoute = require('./Routes/productRoute.js');
const suppliersRoute = require('./Routes/supplierRoute.js');
const customerRoute = require('./Routes/customerRouter.js');
const saleRoute = require('./Routes/saleRoutes.js');
const purchaseRoute = require('./Routes/purchaseRoute.js');
const purchaseCreditRoute = require('./Routes/purchaseCreditRouter.js');
const saleCreditRoute = require('./Routes/saleCreditRouter.js');
const reportRoute = require('./Routes/reportRoute.js');
const settingsRoute = require('./Routes/settingsRoute.js');
const { requireAuth, requireCsrf, requireRole } = require('./Middleware/auth.js');
const { validateEnv } = require('./Config/env.js');
const defaultDb = require('./Config/db.js');

const DEFAULT_WRITE_RATE_LIMIT = 120;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function getAllowedOrigins() {
  const configured = (process.env.FRONTEND_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (configured.length > 0) return configured;
  if (process.env.NODE_ENV === 'production') return [];
  return ['http://localhost:5173', 'http://127.0.0.1:5173'];
}

function createApp({ writeRateLimit = DEFAULT_WRITE_RATE_LIMIT, db = defaultDb } = {}) {
  const app = express();

  app.disable('x-powered-by');

  // One correlation id per request. Generated server-side so a client cannot
  // inject a chosen value into logs; echoed in the header for support tickets.
  app.use((req, res, next) => {
    const requestId = crypto.randomUUID();
    req.requestId = requestId;
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  });

  const trustProxy = Number(process.env.TRUST_PROXY);
  if (Number.isInteger(trustProxy) && trustProxy > 0) {
    app.set('trust proxy', trustProxy);
  }

  app.use(helmet());

  const allowedOrigins = getAllowedOrigins();
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
    })
  );

  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan(':method :url :status :res[content-length] - :response-time ms'));
  }

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const globalLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests. Try again later.' },
  });
  app.use('/api', globalLimiter);

  // Writes are the expensive path (transactions, stock, credits), so they get
  // their own budget. Reads only hit the global limiter above.
  const writeLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: writeRateLimit,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => SAFE_METHODS.has((req.method || 'GET').toUpperCase()),
    message: { message: 'Too many requests. Try again later.' },
  });
  app.use('/api', writeLimiter);

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts. Try again later.' },
  });
  app.use('/api/auth/login', loginLimiter);

  // Readiness, not just liveness: a database outage must report unhealthy so
  // an uptime monitor can alert before the cashier hits a broken screen.
  app.get('/api/health', async (req, res) => {
    try {
      await db.query('SELECT 1');
      res.status(200).send('OK');
    } catch (error) {
      console.error(`[health] database check failed (requestId=${req.requestId}):`, error);
      res.status(503).json({ message: 'Service unavailable' });
    }
  });

  app.use('/api/auth', authRoute);

  // Every remaining API route requires a valid session and CSRF token on writes.
  app.use('/api', requireAuth, requireCsrf);

  // Owner-only modules are blocked for sales accounts at the API boundary;
  // products and customers stay readable for sales but are owner-write-only.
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

  app.use('/api', (req, res) => {
    res.status(404).json({ message: 'Not found' });
  });

  // Central error handler: never echo error.message or stack traces.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ message: 'Request body too large' });
    }
    if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      return res.status(400).json({ message: 'Invalid JSON body' });
    }
    console.error(`[server] unhandled error (requestId=${req.requestId}):`, err);
    return res.status(500).json({ message: 'Server error' });
  });

  return app;
}

const app = createApp();

if (require.main === module) {
  try {
    validateEnv(process.env);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }

  const PORT = process.env.PORT || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
  });
}

module.exports = { app, createApp, getAllowedOrigins };
