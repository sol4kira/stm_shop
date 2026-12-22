const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const argon2 = require('argon2');

process.env.NODE_ENV = 'test';

const { createAuthRouter } = require('../Src/Routes/authRoute.js');
const {
  requireCsrf,
  requireRole,
  createRequireAuth,
} = require('../Src/Middleware/auth.js');
const { listen, request, close, getCookie } = require('./helpers/requestServer.js');

const TEST_PASSWORD = 'correct horse battery staple';

async function createSalesSession(server) {
  const login = await request(server, {
    method: 'POST',
    path: '/api/auth/login',
    body: { username: 'sales1', password: TEST_PASSWORD },
  });
  return {
    login,
    cookie: getCookie(login.headers['set-cookie'], 'stm_sid'),
  };
}

async function createHarness({ now } = {}) {
  const passwordHash = await argon2.hash(TEST_PASSWORD, {
    type: argon2.argon2id,
    memoryCost: 1024,
    timeCost: 1,
    parallelism: 1,
  });
  const users = new Map([
    ['keeper', { shopkeeperId: 1, username: 'keeper', passwordHash, role: 'owner' }],
    ['sales1', { shopkeeperId: 2, username: 'sales1', passwordHash, role: 'sales' }],
  ]);
  const db = {
    async query(sql, params) {
      if (sql.includes('FROM shopkeeper')) {
        const user = users.get(params[0]);
        return [user ? [user] : []];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const sessions = new Map();
  const sessionStore = {
    sessions,
    async createSession(token, shopkeeperId, csrfToken) {
      const owner = [...users.values()].find((u) => u.shopkeeperId === shopkeeperId);
      sessions.set(token, {
        shopkeeperId,
        csrfToken,
        username: owner?.username || 'keeper',
        role: owner?.role || 'owner',
      });
    },
    async getSession(token) {
      return sessions.get(token) || null;
    },
    async destroySession(token) {
      sessions.delete(token);
    },
  };

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    '/api/auth',
    createAuthRouter({
      db,
      sessionStore,
      ...(now ? { now } : {}),
    })
  );
  app.use(
    '/api',
    createRequireAuth({ getSession: sessionStore.getSession }),
    requireCsrf
  );
  app.post('/api/test-write', (req, res) => res.json({ ok: true }));
  app.get('/api/test-read', (req, res) => res.json({ ok: true }));
  app.get('/api/test-owner', requireRole('owner'), (req, res) => res.json({ ok: true }));

  const server = await listen(app);
  return { server, sessions };
}

test('login validates payload and rejects bad credentials generically', async () => {
  const { server } = await createHarness();
  try {
    const empty = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: {},
    });
    assert.equal(empty.status, 400);

    const nonObject = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { username: 42, password: 'x' },
    });
    assert.equal(nonObject.status, 400);

    const wrongPassword = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { username: 'keeper', password: 'wrong' },
    });
    assert.equal(wrongPassword.status, 401);
    assert.deepEqual(wrongPassword.body, { message: 'Invalid credentials' });

    const unknownUser = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { username: 'nobody', password: 'wrong' },
    });
    assert.equal(unknownUser.status, 401);
    assert.deepEqual(unknownUser.body, { message: 'Invalid credentials' });
  } finally {
    await close(server);
  }
});

test('session lifecycle: cookie, csrf, protected write, and server-enforced lock', async () => {
  const { server, sessions } = await createHarness();
  try {
    const unauth = await request(server, { path: '/api/test-read' });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.body.message, 'Authentication required');

    const login = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { username: 'keeper', password: TEST_PASSWORD },
    });
    assert.equal(login.status, 200);
    assert.equal(login.body.username, 'keeper');
    assert.equal(login.body.role, 'owner');
    assert.match(login.body.csrfToken, /^[a-f0-9]{64}$/);

    const cookie = getCookie(login.headers['set-cookie'], 'stm_sid');
    assert.ok(cookie && cookie.length > 10);
    const rawSetCookie = login.headers['set-cookie'].join(';');
    assert.match(rawSetCookie, /HttpOnly/);
    assert.match(rawSetCookie, /SameSite=Lax/);
    assert.match(rawSetCookie, /Path=\//);
    assert.equal(sessions.size, 1);

    const me = await request(server, { path: '/api/auth/me', headers: { cookie } });
    assert.equal(me.status, 200);
    assert.equal(me.body.username, 'keeper');
    assert.equal(me.body.role, 'owner');
    assert.equal(me.body.csrfToken, login.body.csrfToken);
    assert.equal(me.headers['cache-control'], 'no-store');

    const read = await request(server, { path: '/api/test-read', headers: { cookie } });
    assert.equal(read.status, 200);

    const ownerOnly = await request(server, {
      path: '/api/test-owner',
      headers: { cookie },
    });
    assert.equal(ownerOnly.status, 200);

    const sales = await createSalesSession(server);
    assert.equal(sales.login.body.role, 'sales');
    const salesMe = await request(server, {
      path: '/api/auth/me',
      headers: { cookie: sales.cookie },
    });
    assert.equal(salesMe.status, 200);
    assert.equal(salesMe.body.role, 'sales');
    const salesOwnerOnly = await request(server, {
      path: '/api/test-owner',
      headers: { cookie: sales.cookie },
    });
    assert.equal(salesOwnerOnly.status, 403);
    assert.equal(salesOwnerOnly.body.message, 'Forbidden');
    const salesLogout = await request(server, {
      method: 'POST',
      path: '/api/auth/logout',
      headers: {
        cookie: sales.cookie,
        'x-csrf-token': sales.login.body.csrfToken,
        'content-type': 'application/json',
      },
      body: {},
    });
    assert.equal(salesLogout.status, 200);

    const writeNoToken = await request(server, {
      method: 'POST',
      path: '/api/test-write',
      headers: { cookie },
      body: { hello: 'world' },
    });
    assert.equal(writeNoToken.status, 403);

    const wrongToken = await request(server, {
      method: 'POST',
      path: '/api/test-write',
      headers: { cookie, 'x-csrf-token': '0'.repeat(64) },
      body: { hello: 'world' },
    });
    assert.equal(wrongToken.status, 403);

    const nonJson = await request(server, {
      method: 'POST',
      path: '/api/test-write',
      headers: {
        cookie,
        'x-csrf-token': login.body.csrfToken,
        'content-type': 'text/plain',
      },
      body: 'hello',
    });
    assert.equal(nonJson.status, 415);

    const restoreWithoutBody = await request(server, {
      method: 'POST',
      path: '/api/test-write',
      headers: { cookie, 'x-csrf-token': login.body.csrfToken },
    });
    assert.equal(restoreWithoutBody.status, 415);
    assert.deepEqual(restoreWithoutBody.body, { message: 'Unsupported media type' });

    const restoreWithEmptyJson = await request(server, {
      method: 'POST',
      path: '/api/test-write',
      headers: { cookie, 'x-csrf-token': login.body.csrfToken },
      body: {},
    });
    assert.equal(restoreWithEmptyJson.status, 200);

    const writeOk = await request(server, {
      method: 'POST',
      path: '/api/test-write',
      headers: { cookie, 'x-csrf-token': login.body.csrfToken },
      body: { hello: 'world' },
    });
    assert.equal(writeOk.status, 200);

    const lockNoToken = await request(server, {
      method: 'POST',
      path: '/api/auth/lock',
      headers: { cookie },
    });
    assert.equal(lockNoToken.status, 403);
    assert.equal(sessions.size, 1);

    const lock = await request(server, {
      method: 'POST',
      path: '/api/auth/lock',
      headers: {
        cookie,
        'x-csrf-token': login.body.csrfToken,
        'content-type': 'application/json',
      },
      body: {},
    });
    assert.equal(lock.status, 200);
    assert.equal(lock.body.message, 'Locked');
    assert.equal(sessions.size, 0);
    assert.match(lock.headers['set-cookie'].join(';'), /stm_sid=;/);

    // The old cookie is now dead server-side and cannot read or lock API data.
    const afterLockRead = await request(server, {
      path: '/api/test-read',
      headers: { cookie },
    });
    assert.equal(afterLockRead.status, 401);
    const afterLockMe = await request(server, {
      path: '/api/auth/me',
      headers: { cookie },
    });
    assert.equal(afterLockMe.status, 401);
  } finally {
    await close(server);
  }
});

test('logout requires csrf and destroys the session', async () => {
  const { server, sessions } = await createHarness();
  try {
    const login = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { username: 'keeper', password: TEST_PASSWORD },
    });
    const cookie = getCookie(login.headers['set-cookie'], 'stm_sid');
    const logoutNoToken = await request(server, {
      method: 'POST',
      path: '/api/auth/logout',
      headers: { cookie },
    });
    assert.equal(logoutNoToken.status, 403);
    assert.equal(sessions.size, 1);

    const logout = await request(server, {
      method: 'POST',
      path: '/api/auth/logout',
      headers: {
        cookie,
        'x-csrf-token': login.body.csrfToken,
        'content-type': 'application/json',
      },
      body: {},
    });
    assert.equal(logout.status, 200);
    assert.equal(sessions.size, 0);
  } finally {
    await close(server);
  }
});

test('five failed attempts lock the username for 15 minutes', async () => {
  let nowMs = 1_000_000_000;
  const { server } = await createHarness({ now: () => nowMs });
  try {
    const statuses = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await request(server, {
        method: 'POST',
        path: '/api/auth/login',
        body: { username: 'keeper', password: 'wrong-password' },
      });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses, [401, 401, 401, 401, 429]);

    const locked = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { username: 'keeper', password: TEST_PASSWORD },
    });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.message, 'Too many attempts. Try again later.');

    nowMs += 15 * 60 * 1000 + 1;
    const unlocked = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { username: 'keeper', password: TEST_PASSWORD },
    });
    assert.equal(unlocked.status, 200);
  } finally {
    await close(server);
  }
});
