const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

process.env.NODE_ENV = 'test';

const { createApp } = require('../Src/server.js');
const { listen, request, close } = require('./helpers/requestServer.js');

const healthyDb = { query: async () => [[{ ok: 1 }]] };

const PROTECTED_PATHS = [
  '/api/products',
  '/api/supplier',
  '/api/customer',
  '/api/sales',
  '/api/purchase',
  '/api/purchase-credit',
  '/api/sale-credit',
  '/api/reports/data-range',
];

test('every business API route requires authentication and health stays public', async () => {
  const server = await listen(createApp({ db: healthyDb }));
  try {
    const health = await request(server, { path: '/api/health' });
    assert.equal(health.status, 200);
    assert.equal(health.body, 'OK');

    for (const path of PROTECTED_PATHS) {
      const res = await request(server, { path });
      assert.equal(res.status, 401, `GET ${path} must be protected`);
      assert.equal(res.body.message, 'Authentication required');
    }

    const write = await request(server, {
      method: 'POST',
      path: '/api/products',
      body: { productName: 'x' },
    });
    assert.equal(write.status, 401);

    const loginInvalid = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: {},
    });
    assert.equal(loginInvalid.status, 400);
    assert.equal(loginInvalid.body.error, undefined);
  } finally {
    await close(server);
  }
});

test('CORS allows only configured origins with credentials and blocks others', async () => {
  const server = await listen(createApp({ db: healthyDb }));
  try {
    const allowed = await request(server, {
      path: '/api/health',
      headers: { origin: 'http://localhost:5173' },
    });
    assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:5173');
    assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
    assert.match(allowed.headers['access-control-expose-headers'], /X-Request-Id/i);

    const blocked = await request(server, {
      path: '/api/health',
      headers: { origin: 'https://evil.example' },
    });
    assert.equal(blocked.headers['access-control-allow-origin'], undefined);

    const noOrigin = await request(server, { path: '/api/health' });
    assert.equal(noOrigin.status, 200);
  } finally {
    await close(server);
  }
});

test('helmet headers are present and malformed JSON does not leak internals', async () => {
  const server = await listen(createApp({ db: healthyDb }));
  try {
    const res = await request(server, { path: '/api/health' });
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.ok(res.headers['content-security-policy']);
    assert.ok(res.headers['strict-transport-security']);

    const malformed = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: '{"username": ',
    });
    assert.equal(malformed.status, 400);
    assert.deepEqual(malformed.body, { message: 'Invalid JSON body' });
    assert.ok(!JSON.stringify(malformed.body).includes('at '));
  } finally {
    await close(server);
  }
});

test('no controller returns error.message to clients and DB TLS verification is not disabled', () => {
  const controllersDir = 'Src/Controllers';
  for (const file of fs.readdirSync(controllersDir).filter((name) => name.endsWith('.js'))) {
    const source = fs.readFileSync(`${controllersDir}/${file}`, 'utf8');
    assert.ok(!source.includes('error: error.message'), `${file} leaks error.message`);
    assert.ok(!source.includes('error:error.message'), `${file} leaks error.message`);
  }
  for (const dbFile of ['Src/Config/db.js', 'Src/Config/dbConfig.js']) {
    const dbSource = fs.readFileSync(dbFile, 'utf8');
    assert.ok(!dbSource.includes('rejectUnauthorized: false'), dbFile);
  }
});

test('every response carries a fresh request id and errors stay generic', async () => {
  const server = await listen(createApp({ db: healthyDb }));
  try {
    const health = await request(server, { path: '/api/health' });
    assert.equal(health.status, 200);
    assert.match(health.headers['x-request-id'], /^[0-9a-f-]{36}$/);

    const malformed = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: '{"username": ',
    });
    assert.equal(malformed.status, 400);
    assert.match(malformed.headers['x-request-id'], /^[0-9a-f-]{36}$/);
    assert.notEqual(malformed.headers['x-request-id'], health.headers['x-request-id']);
    assert.deepEqual(malformed.body, { message: 'Invalid JSON body' });
  } finally {
    await close(server);
  }
});

test('write requests are rate limited while reads are not', async () => {
  const server = await listen(createApp({ writeRateLimit: 2, db: healthyDb }));
  try {
    const write = () =>
      request(server, {
        method: 'POST',
        path: '/api/products',
        body: { productName: 'x' },
      });

    assert.equal((await write()).status, 401);
    assert.equal((await write()).status, 401);
    const limited = await write();
    assert.equal(limited.status, 429);
    assert.deepEqual(limited.body, { message: 'Too many requests. Try again later.' });

    const read = await request(server, { path: '/api/products' });
    assert.equal(read.status, 401);
  } finally {
    await close(server);
  }
});
