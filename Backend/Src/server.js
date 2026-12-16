const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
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
const { requireAuth, requireCsrf } = require('./Middleware/auth.js');

function getAllowedOrigins() {
  const configured = (process.env.FRONTEND_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (configured.length > 0) return configured;
  if (process.env.NODE_ENV === 'production') return [];
  return ['http://localhost:5173', 'http://127.0.0.1:5173'];
}

function createApp() {
  const app = express();

  app.disable('x-powered-by');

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

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many attempts. Try again later.' },
  });
  app.use('/api/auth/login', loginLimiter);

  app.get('/api/health', (req, res) => {
    res.status(200).send('OK');
  });

  app.use('/api/auth', authRoute);

  // Every remaining API route requires a valid session and CSRF token on writes.
  app.use('/api', requireAuth, requireCsrf);

  app.use('/api/products', productRoute);
  app.use('/api/supplier', suppliersRoute);
  app.use('/api/customer', customerRoute);
  app.use('/api/sales', saleRoute);
  app.use('/api/purchase', purchaseRoute);
  app.use('/api/purchase-credit', purchaseCreditRoute);
  app.use('/api/sale-credit', saleCreditRoute);
  app.use('/api/reports', reportRoute);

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
    console.error('[server] unhandled error:', err);
    return res.status(500).json({ message: 'Server error' });
  });

  return app;
}

const app = createApp();

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

module.exports = { app, createApp, getAllowedOrigins };
