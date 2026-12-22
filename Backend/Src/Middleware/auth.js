const crypto = require('crypto');
const { getSession, SESSION_COOKIE } = require('../Config/sessionStore');

function timingSafeEqualStrings(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createRequireAuth({ getSession: getSessionFn = getSession } = {}) {
  return async function requireAuth(req, res, next) {
    try {
      const token = req.cookies ? req.cookies[SESSION_COOKIE] : undefined;
      const session = await getSessionFn(token);
      if (!session) {
        return res.status(401).json({ message: 'Authentication required' });
      }
      req.shopkeeperId = session.shopkeeperId;
      req.session = session;
      return next();
    } catch (error) {
      console.error(`[auth] session lookup failed (requestId=${req.requestId || 'n/a'}):`, error);
      return res.status(500).json({ message: 'Server error' });
    }
  };
}

const requireAuth = createRequireAuth();

function requireRole(...allowedRoles) {
  return function authorizeRole(req, res, next) {
    const role = req.session && req.session.role;
    if (!role || !allowedRoles.includes(role)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    return next();
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Requires the per-session CSRF token on every state-changing request, and
// requires JSON bodies on POST/PUT/PATCH to block simple form CSRF.
function requireCsrf(req, res, next) {
  const method = (req.method || 'GET').toUpperCase();
  if (SAFE_METHODS.has(method)) return next();

  const provided = req.get ? req.get('x-csrf-token') : undefined;
  const expected = req.session ? req.session.csrfToken : undefined;
  if (!timingSafeEqualStrings(provided, expected)) {
    return res.status(403).json({ message: 'Invalid request token' });
  }

  if ((method === 'POST' || method === 'PUT' || method === 'PATCH') && !req.is('application/json')) {
    return res.status(415).json({ message: 'Unsupported media type' });
  }
  return next();
}

module.exports = {
  requireAuth,
  createRequireAuth,
  requireRole,
  requireCsrf,
  timingSafeEqualStrings,
  SESSION_COOKIE,
};
