const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function makeRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

function loadController({ connection }) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, '../Src/Controllers/salesControllers.js');
  delete require.cache[dbPath];
  delete require.cache[controllerPath];
  const dbMock = {
    query: async () => { throw new Error('pool.query should not be used in createSale'); },
    getConnection: async () => connection,
  };
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: dbMock };
  return require(controllerPath);
}

function makeConnection({ outstanding = '0.00', limit = '50000.00', calls }) {
  const connection = {
    beginTransaction: async () => calls.push({ event: 'begin' }),
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM sale') && sql.includes('requestId') && sql.includes('FOR UPDATE')) {
        return [[]];
      }
      if (/SELECT productId, productUnit FROM product WHERE productId = \? FOR UPDATE/i.test(sql)) {
        return [[{ productId: 9, productUnit: 'pec' }]];
      }
      if (/FROM shop_setting/i.test(sql)) {
        return [[{ settingValue: limit }]];
      }
      if (/SUM\(saleCreditAmount\)/i.test(sql)) {
        return [[{ outstandingDebt: outstanding }]];
      }
      if (sql.startsWith('INSERT INTO sale (saleTotalAmount,customerId,requestId)')) {
        return [{ insertId: 55 }];
      }
      if (sql.startsWith('INSERT INTO sale_item')) {
        return [{ insertId: 1 }];
      }
      if (sql.includes('UPDATE product') && sql.includes('productQuantity = productQuantity - ?')) {
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('UPDATE sale SET saleTotalAmount')) {
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('INSERT INTO sale_payment')) {
        return [{ insertId: 1 }];
      }
      if (sql.startsWith('INSERT INTO sale_credit')) {
        return [{ insertId: 1 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    commit: async () => calls.push({ event: 'commit' }),
    rollback: async () => calls.push({ event: 'rollback' }),
    release: () => calls.push({ event: 'release' }),
  };
  return connection;
}

function creditSaleBody(overrides = {}) {
  return {
    customerId: 7,
    items: [{ productId: 9, quantity: 5, salePrice: 100 }],
    payment: { salePaymentType: 'credit', salePaymentAmount: 100 },
    requestId: 'sale-req-limit-1',
    ...overrides,
  };
}

test('credit sale is blocked with 409 when customer outstanding debt exceeds the limit', async () => {
  const calls = [];
  const connection = makeConnection({ outstanding: '50001.00', limit: '50000.00', calls });
  const { createSale } = loadController({ connection });
  const res = makeRes();

  await createSale({ body: creditSaleBody() }, res);

  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, {
    message: 'Customer outstanding debt exceeds the limit. Collect a payment first.',
  });
  assert.ok(calls.some((c) => c.event === 'rollback'));
  assert.ok(calls.some((c) => c.event === 'release'));
  assert.ok(!calls.some((c) => c.sql && c.sql.startsWith('INSERT INTO sale (')));
  assert.ok(!calls.some((c) => c.event === 'commit'));
});

test('credit sale is allowed when outstanding debt equals the limit', async () => {
  const calls = [];
  const connection = makeConnection({ outstanding: '50000.00', limit: '50000.00', calls });
  const { createSale } = loadController({ connection });
  const res = makeRes();

  await createSale({ body: creditSaleBody() }, res);

  assert.equal(res.statusCode, 201);
  assert.ok(calls.some((c) => c.event === 'commit'));
});

test('cash sale still succeeds when customer outstanding debt is above the limit', async () => {
  const calls = [];
  const connection = makeConnection({ outstanding: '90000.00', limit: '50000.00', calls });
  const { createSale } = loadController({ connection });
  const res = makeRes();

  await createSale(
    {
      body: creditSaleBody({
        payment: { salePaymentType: 'cash', salePaymentAmount: 500 },
      }),
    },
    res
  );

  assert.equal(res.statusCode, 201);
  assert.ok(calls.some((c) => c.event === 'commit'));
});

test('walk-in credit sale with zero unpaid balance is not blocked', async () => {
  const calls = [];
  const connection = makeConnection({ outstanding: '90000.00', limit: '50000.00', calls });
  const { createSale } = loadController({ connection });
  const res = makeRes();

  await createSale(
    {
      body: creditSaleBody({
        customerId: 7,
        payment: { salePaymentType: 'credit', salePaymentAmount: 500 },
      }),
    },
    res
  );

  assert.equal(res.statusCode, 201);
  assert.ok(calls.some((c) => c.event === 'commit'));
});

test('credit increase is blocked when debt is already over a lowered limit even with a partial payment', async () => {
  const calls = [];
  const connection = makeConnection({ outstanding: '6000.00', limit: '5000.00', calls });
  const { createSale } = loadController({ connection });
  const res = makeRes();

  await createSale(
    {
      body: creditSaleBody({
        payment: { salePaymentType: 'credit', salePaymentAmount: 499.99 },
      }),
    },
    res
  );

  assert.equal(res.statusCode, 409);
  assert.ok(calls.some((c) => c.event === 'rollback'));
  assert.ok(!calls.some((c) => c.sql && c.sql.startsWith('INSERT INTO sale (')));
});
