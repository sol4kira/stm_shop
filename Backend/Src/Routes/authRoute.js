const express = require('express');
const crypto = require('crypto');
const argon2 = require('argon2');
const defaultDb = require('../Config/db');
const defaultSessionStore = require('../Config/sessionStore');
const {
  createRequireAuth,
  requireCsrf,
  SESSION_COOKIE,
} = require('../Middleware/auth');
const { securityLog } = require('../Utils/securityLog');

const SESSION_TTL_MS = defaultSessionStore.SESSION_TTL_HOURS * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const STALE_FAILURE_MS = 60 * 60 * 1000;
const MAX_USERNAME_LENGTH = 64;
const MAX_PASSWORD_LENGTH = 256;
const ALLOWED_SAME_SITE = new Set(['strict', 'lax', 'none']);

// Valid argon2id hash used to equalize verification cost for unknown usernames.
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$OTFdyo4mZrGqPtvn1hHVDQ$Hp6jd3yzqT/go+/Kvhd++sGGg4odEraUrCgJCHI1qCA';

function getCookieBaseOptions() {
  const isProduction = process.env.NODE_ENV === 'production';
  const configured = String(process.env.COOKIE_SAME_SITE || '').toLowerCase();
  const sameSite = ALLOWED_SAME_SITE.has(configured)
    ? configured
    : isProduction
      ? 'none'
      : 'lax';
  const secure = isProduction || sameSite === 'none' || process.env.COOKIE_SECURE === 'true';
  return { httpOnly: true, secure, sameSite, path: '/' };
}

function pruneFailures(failures, nowMs) {
  for (const [key, entry] of failures) {
    const lockExpired = !entry.lockedUntil || entry.lockedUntil <= nowMs;
    const stale = nowMs - (entry.updatedAt || 0) > STALE_FAILURE_MS;
    if (lockExpired && stale) failures.delete(key);
  }
}

function createAuthRouter({
  db = defaultDb,
  sessionStore = defaultSessionStore,
  failures = new Map(),
  now = () => Date.now(),
} = {}) {
  const router = express.Router();
  const requireAuth = createRequireAuth({ getSession: sessionStore.getSession });

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/login', async (req, res) => {
    const { username, password } = req.body || {};
    const invalidShape =
      typeof username !== 'string' ||
      typeof password !== 'string' ||
      username.trim().length === 0 ||
      password.length === 0 ||
      username.length > MAX_USERNAME_LENGTH ||
      password.length > MAX_PASSWORD_LENGTH;

    if (invalidShape) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    const trimmedUsername = username.trim();
    const lockKey = trimmedUsername.toLowerCase();
    const nowMs = now();

    if (failures.size > 1000) pruneFailures(failures, nowMs);

    const existing = failures.get(lockKey);
    if (existing && existing.lockedUntil > nowMs) {
      securityLog('login_locked', { username: trimmedUsername, ip: req.ip });
      return res.status(429).json({ message: 'Too many attempts. Try again later.' });
    }
    if (existing && existing.lockedUntil && existing.lockedUntil <= nowMs) {
      failures.delete(lockKey);
    }

    try {
      const [rows] = await db.query(
        'SELECT shopkeeperId, username, passwordHash, role FROM shopkeeper WHERE username = ? LIMIT 1',
        [trimmedUsername]
      );
      const user = rows[0];

      let passwordOk = false;
      try {
        passwordOk = await argon2.verify(user ? user.passwordHash : DUMMY_PASSWORD_HASH, password);
      } catch (verifyError) {
        console.error(`[auth] password verify failed (requestId=${req.requestId || 'n/a'}):`, verifyError);
        passwordOk = false;
      }

      if (!user || !passwordOk) {
        const current = failures.get(lockKey);
        const count = (current?.count || 0) + 1;
        const lockedUntil = count >= MAX_FAILURES ? nowMs + LOCKOUT_MS : 0;
        failures.set(lockKey, { count, lockedUntil, updatedAt: nowMs });
        securityLog('login_failed', {
          username: trimmedUsername,
          ip: req.ip,
          failures: count,
        });
        if (lockedUntil) {
          securityLog('login_locked', { username: trimmedUsername, ip: req.ip });
          return res.status(429).json({ message: 'Too many attempts. Try again later.' });
        }
        return res.status(401).json({ message: 'Invalid credentials' });
      }

      failures.delete(lockKey);

      const existingToken = req.cookies ? req.cookies[SESSION_COOKIE] : undefined;
      if (existingToken) {
        await sessionStore.destroySession(existingToken).catch(() => {});
      }

      const token = crypto.randomBytes(32).toString('hex');
      const csrfToken = crypto.randomBytes(32).toString('hex');
      await sessionStore.createSession(token, user.shopkeeperId, csrfToken);

      res.cookie(SESSION_COOKIE, token, {
        ...getCookieBaseOptions(),
        maxAge: SESSION_TTL_MS,
      });
      securityLog(
        'login_ok',
        { username: user.username, shopkeeperId: user.shopkeeperId, ip: req.ip },
        'info'
      );
      return res.json({
        message: 'Signed in',
        shopkeeperId: user.shopkeeperId,
        username: user.username,
        role: user.role,
        csrfToken,
      });
    } catch (error) {
      console.error(`[auth] login failed (requestId=${req.requestId || 'n/a'}):`, error);
      return res.status(500).json({ message: 'Server error' });
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({
      shopkeeperId: req.shopkeeperId,
      username: req.session.username,
      role: req.session.role,
      csrfToken: req.session.csrfToken,
    });
  });

  router.post('/lock', requireAuth, requireCsrf, async (req, res) => {
    try {
      await sessionStore.destroySession(req.cookies[SESSION_COOKIE]);
      res.clearCookie(SESSION_COOKIE, getCookieBaseOptions());
      securityLog('lock', { shopkeeperId: req.shopkeeperId, ip: req.ip }, 'info');
      return res.json({ message: 'Locked' });
    } catch (error) {
      console.error(`[auth] lock failed (requestId=${req.requestId || 'n/a'}):`, error);
      return res.status(500).json({ message: 'Server error' });
    }
  });

  router.post('/logout', requireAuth, requireCsrf, async (req, res) => {
    try {
      await sessionStore.destroySession(req.cookies[SESSION_COOKIE]);
      res.clearCookie(SESSION_COOKIE, getCookieBaseOptions());
      securityLog('logout', { shopkeeperId: req.shopkeeperId, ip: req.ip }, 'info');
      return res.json({ message: 'Signed out' });
    } catch (error) {
      console.error(`[auth] logout failed (requestId=${req.requestId || 'n/a'}):`, error);
      return res.status(500).json({ message: 'Server error' });
    }
  });

  return router;
}

const authRoute = createAuthRouter();
authRoute.createAuthRouter = createAuthRouter;
authRoute.DUMMY_PASSWORD_HASH = DUMMY_PASSWORD_HASH;
authRoute.MAX_FAILURES = MAX_FAILURES;
authRoute.LOCKOUT_MS = LOCKOUT_MS;

module.exports = authRoute;
