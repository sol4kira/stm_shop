// Verifies the owner/sales route permission matrix end to end through
// createApp. The database module is replaced with an in-memory fake so login,
// sessions, products, settings, and permission rejections run without MySQL.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const argon2 = require('argon2');

process.env.NODE_ENV = 'test';

const { listen, request, close, getCookie } = require('./helpers/requestServer.js');

const TEST_PASSWORD = 'correct horse battery staple';

async function createRoleHarness() {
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
  const sessions = new Map();
  const productRows = [
    {
      productId: 1,
      productName: 'Notebook',
      productPurchasingPrice: 10.5,
      productSellingPrice: 15,
      productQuantity: 5,
      productUnit: 'pec',
      unitLocked: 0,
    },
  ];
  const settings = new Map([['max_customer_debt', '50000.00']]);

  const db = {
    async query(sql, params = []) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      if (/SELECT shopkeeperId, username, passwordHash, role FROM shopkeeper/i.test(text)) {
        const user = users.get(params[0]);
        return [user ? [user] : []];
      }
      if (/INSERT INTO session/i.test(text)) {
        sessions.set(params[0], {
          tokenHash: params[0],
          shopkeeperId: params[1],
          csrfToken: params[2],
        });
        return [{}];
      }
      if (/DELETE FROM session WHERE createdAt/i.test(text)) return [{}];
      if (/FROM session s JOIN shopkeeper k/i.test(text)) {
        const session = sessions.get(params[0]);
        if (!session) return [[]];
        const user = [...users.values()].find((u) => u.shopkeeperId === session.shopkeeperId);
        return [[{ ...session, username: user.username, role: user.role }]];
      }
      if (/DELETE FROM session WHERE tokenHash/i.test(text)) {
        sessions.delete(params[0]);
        return [{}];
      }
      if (/FROM shop_setting/i.test(text)) {
        const value = settings.get('max_customer_debt');
        return [value === undefined ? [] : [{ settingValue: value }]];
      }
      if (/INSERT INTO shop_setting/i.test(text)) {
        const key = params.find((p) => p === 'max_customer_debt') || params[0];
        const value = params[0] === 'max_customer_debt' ? params[1] : params[0];
        settings.set(key, value);
        return [{}];
      }
      if (/SUM\(saleCreditAmount\)/i.test(text)) {
        return [[{ totalOwed: 123.45, totalCount: 2 }]];
      }
      if (/FROM product p/i.test(text)) return [productRows.map((row) => ({ ...row }))];
      if (/SELECT \* FROM customer/i.test(text)) return [[{ customerId: 1, customerName: 'Dawit' }]];
      if (/FROM supplier/i.test(text)) return [[{ supplierId: 1, supplierName: 'Bole' }]];
      return [[]];
    },
  };

  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  delete require.cache[dbPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };

  const { createApp } = require('../Src/server.js');
  const server = await listen(createApp({ db }));

  async function login(username) {
    const res = await request(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { username, password: TEST_PASSWORD },
    });
    assert.equal(res.status, 200, `login failed for ${username}`);
    return {
      cookie: getCookie(res.headers['set-cookie'], 'stm_sid'),
      csrfToken: res.body.csrfToken,
      role: res.body.role,
    };
  }

  return { server, login };
}

test('sales accounts are limited to their permitted API surface', async () => {
  const { server, login } = await createRoleHarness();
  try {
    const sales = await login('sales1');
    assert.equal(sales.role, 'sales');
    const headers = { cookie: sales.cookie, 'x-csrf-token': sales.csrfToken };

    const products = await request(server, { path: '/api/products', headers: { cookie: sales.cookie } });
    assert.equal(products.status, 200);
    assert.equal(products.body[0].productPurchasingPrice, undefined);
    assert.ok(!('productPurchasingPrice' in products.body[0]));

    for (const [method, path] of [
      ['POST', '/api/products'],
      ['PUT', '/api/products/1'],
      ['DELETE', '/api/products/1'],
      ['POST', '/api/customer'],
      ['PUT', '/api/customer/1'],
      ['DELETE', '/api/customer/1'],
    ]) {
      const res = await request(server, { method, path, headers, body: {} });
      assert.equal(res.status, 403, `${method} ${path} must be owner-only`);
    }

    for (const path of [
      '/api/supplier',
      '/api/purchase',
      '/api/purchase-credit',
      '/api/reports/data-range',
      '/api/sales/report-summary',
      '/api/sales/report-details',
      '/api/sale-credit/report-details',
      '/api/sale-credit/report-summary',
      '/api/sale-credit/report-summary-total',
    ]) {
      const res = await request(server, { path, headers: { cookie: sales.cookie } });
      assert.equal(res.status, 403, `GET ${path} must be owner-only`);
    }

    const customers = await request(server, { path: '/api/customer', headers: { cookie: sales.cookie } });
    assert.equal(customers.status, 200);

    const salesList = await request(server, { path: '/api/sales', headers: { cookie: sales.cookie } });
    assert.equal(salesList.status, 200);

    const saleWrite = await request(server, {
      method: 'POST',
      path: '/api/sales',
      headers,
      body: {},
    });
    assert.equal(saleWrite.status, 400, 'sales may create sales; validation runs after the guard');

    const credits = await request(server, {
      path: '/api/sale-credit',
      headers: { cookie: sales.cookie },
    });
    assert.equal(credits.status, 200);

    const creditPayment = await request(server, {
      method: 'POST',
      path: '/api/sale-credit/1/payment',
      headers,
      body: {},
    });
    assert.equal(creditPayment.status, 403, 'only owners may record customer credit payments');

    const settings = await request(server, {
      path: '/api/settings',
      headers: { cookie: sales.cookie },
    });
    assert.equal(settings.status, 200);
    assert.deepEqual(settings.body, { maxCustomerDebt: 50000 });

    const settingsWrite = await request(server, {
      method: 'PUT',
      path: '/api/settings',
      headers,
      body: { maxCustomerDebt: 1000 },
    });
    assert.equal(settingsWrite.status, 403);
  } finally {
    await close(server);
  }
});

test('owner accounts keep full read/write access and see cost prices', async () => {
  const { server, login } = await createRoleHarness();
  try {
    const owner = await login('keeper');
    assert.equal(owner.role, 'owner');
    const headers = { cookie: owner.cookie, 'x-csrf-token': owner.csrfToken };

    const products = await request(server, { path: '/api/products', headers: { cookie: owner.cookie } });
    assert.equal(products.status, 200);
    assert.equal(products.body[0].productPurchasingPrice, 10.5);

    const productWrite = await request(server, {
      method: 'POST',
      path: '/api/products',
      headers,
      body: {},
    });
    assert.equal(productWrite.status, 400, 'owner write passes the role guard and reaches validation');

    const suppliers = await request(server, { path: '/api/supplier', headers: { cookie: owner.cookie } });
    assert.equal(suppliers.status, 200);

    const salesSummary = await request(server, {
      path: '/api/sales/report-summary?from=2026-01-01&to=2026-01-31',
      headers: { cookie: owner.cookie },
    });
    assert.equal(salesSummary.status, 200);

    const creditSummary = await request(server, {
      path: '/api/sale-credit/report-summary',
      headers: { cookie: owner.cookie },
    });
    assert.equal(creditSummary.status, 200);
    assert.deepEqual(creditSummary.body, { totalOwed: 123.45, totalCount: 2 });

    const creditPayment = await request(server, {
      method: 'POST',
      path: '/api/sale-credit/1/payment',
      headers,
      body: {},
    });
    assert.equal(creditPayment.status, 400, 'owner payment write passes the role guard and reaches validation');

    const settingsWrite = await request(server, {
      method: 'PUT',
      path: '/api/settings',
      headers,
      body: { maxCustomerDebt: 60000 },
    });
    assert.equal(settingsWrite.status, 200);
    assert.deepEqual(settingsWrite.body, { maxCustomerDebt: 60000 });
  } finally {
    await close(server);
  }
});
