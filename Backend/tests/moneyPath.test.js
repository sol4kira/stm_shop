// Phase 2: money-path safety. These tests pin down the rules that protect the
// shop's books: totals are summed in integer cents, credit is derived on the
// server (never trusted from the client), a walk-in sale cannot run a tab, and
// recording a sale or purchase no longer flips the product archive flag.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function makeRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function loadController(name, dbMock) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, `../Src/Controllers/${name}.js`);
  delete require.cache[dbPath];
  delete require.cache[controllerPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: dbMock };
  return require(controllerPath);
}

// Records every statement and answers the ones the happy path needs. Anything
// else throws, so an unexpected query fails the test instead of passing silently.
function makeConnection(kind, options = {}) {
  const calls = [];
  const units = options.units || {};
  const missingProducts = new Set((options.missingProducts || []).map(Number));
  const connection = {
    calls,
    beginTransaction: async () => calls.push({ sql: 'BEGIN' }),
    commit: async () => calls.push({ sql: 'COMMIT' }),
    rollback: async () => calls.push({ sql: 'ROLLBACK' }),
    release: () => calls.push({ sql: 'RELEASE' }),
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (/SELECT productId, productUnit FROM product WHERE productId = \? FOR UPDATE/i.test(sql)) {
        if (missingProducts.has(Number(params[0]))) return [[]];
        return [[{ productId: Number(params[0]), productUnit: units[params[0]] || 'pec' }]];
      }
      if (/FOR UPDATE/i.test(sql)) return [[]];
      if (/FROM shop_setting/i.test(sql)) return [[{ settingValue: '50000.00' }]];
      if (/SUM\(saleCreditAmount\)/i.test(sql)) return [[{ outstandingDebt: '0.00' }]];
      if (new RegExp(`^INSERT INTO ${kind}\\s*\\(`).test(sql)) return [{ insertId: 55 }];
      if (new RegExp(`^INSERT INTO ${kind}_item`).test(sql)) return [{ insertId: 1 }];
      if (sql.includes('UPDATE product') && sql.includes('productQuantity')) {
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith(`UPDATE ${kind} SET`)) return [{ affectedRows: 1 }];
      if (new RegExp(`^INSERT INTO ${kind}_payment`).test(sql)) return [{ insertId: 1 }];
      if (new RegExp(`^INSERT INTO ${kind}_credit`).test(sql)) return [{ insertId: 1 }];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
  return connection;
}

function statements(connection, prefix) {
  return connection.calls.filter((call) => call.sql.startsWith(prefix));
}

// --- money utilities -------------------------------------------------------

test('money helpers add decimal amounts without float drift', () => {
  const { toCents, sumCents, centsToNumber, centsToAmount } = require('../Src/Utils/money.js');

  assert.equal(toCents('0.10'), 10);
  assert.equal(toCents('0.20'), 20);
  assert.equal(sumCents([toCents('0.10'), toCents('0.20')]), 30);
  assert.equal(centsToNumber(30), 0.3);
  assert.equal(centsToNumber(sumCents([toCents(19.99), toCents(0.01)])), 20);
  assert.equal(centsToAmount(30), '0.30');
});

test('money helpers reject missing, malformed, and sub-cent amounts', () => {
  const { toCents } = require('../Src/Utils/money.js');

  assert.equal(toCents(''), null);
  assert.equal(toCents(null), null);
  assert.equal(toCents(undefined), null);
  assert.equal(toCents('abc'), null);
  assert.equal(toCents('1.005'), null);
  assert.equal(toCents(1.005), null);
  assert.equal(toCents('-5'), null);
  assert.equal(toCents(Infinity), null);
});

// --- sales -----------------------------------------------------------------

test('createSale refuses a credit sale for the walk-in customer before any query', async () => {
  let connectionsOpened = 0;
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => {
      connectionsOpened += 1;
      return makeConnection('sale');
    },
  });

  const res = makeRes();
  await createSale(
    {
      body: {
        customerId: 0,
        items: [{ productId: 9, quantity: 1, salePrice: 100 }],
        payment: { salePaymentType: 'credit', salePaymentAmount: 0 },
        requestId: 'sale-walkin-credit',
      },
    },
    res
  );

  assert.equal(res.statusCode, 400);
  assert.match(String(res.body.message || ''), /walk-in/i);
  assert.equal(connectionsOpened, 0);
});

test('createSale refuses a paid amount above the total', async () => {
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => makeConnection('sale'),
  });

  const res = makeRes();
  await createSale(
    {
      body: {
        customerId: 1,
        items: [{ productId: 9, quantity: 1, salePrice: 100 }],
        payment: { salePaymentType: 'cash', salePaymentAmount: 150 },
        requestId: 'sale-overpay',
      },
    },
    res
  );

  assert.equal(res.statusCode, 400);
  assert.match(String(res.body.message || ''), /exceed|paid/i);
});

test('createSale refuses a cash sale that is only partly paid', async () => {
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => makeConnection('sale'),
  });

  const res = makeRes();
  await createSale(
    {
      body: {
        customerId: 1,
        items: [{ productId: 9, quantity: 1, salePrice: 100 }],
        payment: { salePaymentType: 'cash', salePaymentAmount: 40 },
        requestId: 'sale-underpay',
      },
    },
    res
  );

  assert.equal(res.statusCode, 400);
  assert.match(String(res.body.message || ''), /equal|paid|total/i);
});

test('createSale stores the derived credit amounts, not the client values', async () => {
  const connection = makeConnection('sale');
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createSale(
    {
      body: {
        customerId: 1,
        items: [
          { productId: 9, quantity: 2, salePrice: '0.10' },
          { productId: 9, quantity: 1, salePrice: '0.20' },
        ],
        // The client claims a bogus credit amount; the server must ignore it.
        payment: { salePaymentType: 'credit', salePaymentAmount: '0.10' },
        credit: { saleCreditAmount: '999999' },
        requestId: 'sale-credit-1',
      },
    },
    res
  );

  assert.equal(res.statusCode, 201);
  const [creditInsert] = statements(connection, 'INSERT INTO sale_credit');
  assert.ok(creditInsert, 'a credit row is recorded when credit is greater than zero');
  assert.deepEqual(creditInsert.params, ['0.30', '0.40', 55, 1]);
  assert.equal(res.body.saleTotalAmount, 0.4);
});

test('createSale skips the credit row when the credit is fully paid', async () => {
  const connection = makeConnection('sale');
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createSale(
    {
      body: {
        customerId: 1,
        items: [{ productId: 9, quantity: 1, salePrice: 100 }],
        payment: { salePaymentType: 'credit', salePaymentAmount: 100 },
        requestId: 'sale-credit-zero',
      },
    },
    res
  );

  assert.equal(res.statusCode, 201);
  assert.equal(statements(connection, 'INSERT INTO sale_credit').length, 0);
});

test('createSale accepts decimal meter quantities and stores them exactly', async () => {
  const connection = makeConnection('sale', { units: { 9: 'mt' } });
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createSale(
    {
      body: {
        customerId: 1,
        items: [{ productId: 9, quantity: '2.125', salePrice: '10.00' }],
        payment: { salePaymentType: 'cash', salePaymentAmount: '21.25' },
        requestId: 'sale-meter-1',
      },
    },
    res
  );

  assert.equal(res.statusCode, 201);
  const itemInsert = connection.calls.find((call) => call.sql.startsWith('INSERT INTO sale_item'));
  assert.deepEqual(itemInsert.params, ['10.00', '2.125', 9, 55]);
  const stockUpdate = connection.calls.find((call) => call.sql.includes('UPDATE product') && call.sql.includes('productQuantity'));
  assert.deepEqual(stockUpdate.params, ['2.125', 9, '2.125']);
  assert.equal(res.body.saleTotalAmount, 21.25);
});

test('createSale rounds a meter line total half-up to whole cents', async () => {
  const connection = makeConnection('sale', { units: { 9: 'mt' } });
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createSale(
    {
      body: {
        customerId: 1,
        items: [{ productId: 9, quantity: '0.5', salePrice: '0.01' }],
        payment: { salePaymentType: 'cash', salePaymentAmount: '0.01' },
        requestId: 'sale-meter-rounding',
      },
    },
    res
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.saleTotalAmount, 0.01);
});

test('createSale rejects decimal quantities for piece and carton', async () => {
  for (const unit of ['pec', 'ctn']) {
    const connection = makeConnection('sale', { units: { 9: unit } });
    const { createSale } = loadController('salesControllers', {
      query: async () => {
        throw new Error('pool.query should not be used in createSale');
      },
      getConnection: async () => connection,
    });

    const res = makeRes();
    await createSale(
      {
        body: {
          customerId: 1,
          items: [{ productId: 9, quantity: '1.5', salePrice: 100 }],
          payment: { salePaymentType: 'cash', salePaymentAmount: 100 },
          requestId: `sale-fraction-${unit}`,
        },
      },
      res
    );
    assert.equal(res.statusCode, 400, unit);
    assert.ok(connection.calls.some((call) => call.sql === 'ROLLBACK'));
    assert.ok(!connection.calls.some((call) => call.sql.startsWith('INSERT INTO sale_item')));
  }
});

test('createSale rejects an unknown product before writing anything', async () => {
  const connection = makeConnection('sale', { missingProducts: [9] });
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createSale(
    {
      body: {
        customerId: 1,
        items: [{ productId: 9, quantity: 1, salePrice: 100 }],
        payment: { salePaymentType: 'cash', salePaymentAmount: 100 },
        requestId: 'sale-missing-product',
      },
    },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.ok(connection.calls.some((call) => call.sql === 'ROLLBACK'));
  assert.ok(!connection.calls.some((call) => call.sql.startsWith('INSERT INTO sale ')));
});

test('createSale never writes the product archive flag', async () => {
  const connection = makeConnection('sale');
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createSale(
    {
      body: {
        customerId: 1,
        items: [{ productId: 9, quantity: 1, salePrice: 100 }],
        payment: { salePaymentType: 'cash', salePaymentAmount: 100 },
        requestId: 'sale-no-archive',
      },
    },
    res
  );

  assert.equal(res.statusCode, 201);
  assert.ok(!connection.calls.some((call) => /isActive/i.test(call.sql)));
});

test('createSale releases the connection and answers 500 when the pool fails', async () => {
  const { createSale } = loadController('salesControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createSale');
    },
    getConnection: async () => {
      throw new Error('pool exhausted');
    },
  });

  const originalError = console.error;
  console.error = () => {};
  try {
    const res = makeRes();
    await createSale(
      {
        body: {
          customerId: 1,
          items: [{ productId: 9, quantity: 1, salePrice: 100 }],
          payment: { salePaymentType: 'cash', salePaymentAmount: 100 },
          requestId: 'sale-pool-down',
        },
      },
      res
    );

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
  } finally {
    console.error = originalError;
  }
});

// --- purchases -------------------------------------------------------------

test('createPurchase refuses a purchase without a registered supplier', async () => {
  let connectionsOpened = 0;
  const { createPurchase } = loadController('purchaseControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createPurchase');
    },
    getConnection: async () => {
      connectionsOpened += 1;
      return makeConnection('purchase');
    },
  });

  const res = makeRes();
  await createPurchase(
    {
      body: {
        supplierId: 0,
        items: [{ productId: 2, quantity: 1, purchasePrice: 100 }],
        payment: { purchasePaymentType: 'cash', purchasePaymentAmount: 100 },
        requestId: 'purchase-no-supplier',
      },
    },
    res
  );

  assert.equal(res.statusCode, 400);
  assert.match(String(res.body.message || ''), /supplier/i);
  assert.equal(connectionsOpened, 0);
});

test('createPurchase stores the derived credit amounts', async () => {
  const connection = makeConnection('purchase');
  const { createPurchase } = loadController('purchaseControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createPurchase');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createPurchase(
    {
      body: {
        supplierId: 3,
        items: [{ productId: 2, quantity: 3, purchasePrice: '10.10' }],
        payment: { purchasePaymentType: 'credit', purchasePaymentAmount: '10.00' },
        credit: { purchaseCreditAmount: '1' },
        requestId: 'purchase-credit-1',
      },
    },
    res
  );

  assert.equal(res.statusCode, 201);
  const [creditInsert] = statements(connection, 'INSERT INTO purchase_credit');
  assert.ok(creditInsert);
  assert.deepEqual(creditInsert.params, ['20.30', '30.30', 55, 3]);
  assert.equal(res.body.purchaseTotalAmount, 30.3);
});

test('createPurchase stores a supplied purchase date and leaves the default when omitted', async () => {
  const datedConnection = makeConnection('purchase');
  const { createPurchase } = loadController('purchaseControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createPurchase');
    },
    getConnection: async () => datedConnection,
  });

  const dated = makeRes();
  await createPurchase(
    {
      body: {
        supplierId: 3,
        purchDate: 'ignored',
        purchaseDate: '2026-12-01',
        items: [{ productId: 2, quantity: 1, purchasePrice: 100 }],
        payment: { purchasePaymentType: 'cash', purchasePaymentAmount: 100 },
        requestId: 'purchase-dated-1',
      },
    },
    dated
  );
  assert.equal(dated.statusCode, 201);
  const purchaseInsert = datedConnection.calls.find((call) =>
    call.sql.startsWith('INSERT INTO purchase(')
  );
  assert.match(purchaseInsert.sql, /purchaseDate/);
  assert.deepEqual(purchaseInsert.params, ['2026-12-01', 0, 3, 'purchase-dated-1']);

  const defaultConnection = makeConnection('purchase');
  const controller = loadController('purchaseControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createPurchase');
    },
    getConnection: async () => defaultConnection,
  });
  const undated = makeRes();
  await controller.createPurchase(
    {
      body: {
        supplierId: 3,
        items: [{ productId: 2, quantity: 1, purchasePrice: 100 }],
        payment: { purchasePaymentType: 'cash', purchasePaymentAmount: 100 },
        requestId: 'purchase-undated-1',
      },
    },
    undated
  );
  assert.equal(undated.statusCode, 201);
  const defaultInsert = defaultConnection.calls.find((call) =>
    call.sql.startsWith('INSERT INTO purchase(')
  );
  assert.doesNotMatch(defaultInsert.sql, /purchaseDate/i);
  assert.deepEqual(defaultInsert.params, [0, 3, 'purchase-undated-1']);
});

test('createPurchase rejects an invalid purchase date before querying', async () => {
  let connections = 0;
  const { createPurchase } = loadController('purchaseControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createPurchase');
    },
    getConnection: async () => {
      connections += 1;
      return makeConnection('purchase');
    },
  });

  const res = makeRes();
  await createPurchase(
    {
      body: {
        supplierId: 3,
        purchaseDate: '2026-02-31',
        items: [{ productId: 2, quantity: 1, purchasePrice: 100 }],
        payment: { purchasePaymentType: 'cash', purchasePaymentAmount: 100 },
        requestId: 'purchase-bad-date',
      },
    },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.equal(connections, 0);
});

test('createPurchase accepts decimal meter quantities and stores them exactly', async () => {
  const connection = makeConnection('purchase', { units: { 2: 'mt' } });
  const { createPurchase } = loadController('purchaseControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createPurchase');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createPurchase(
    {
      body: {
        supplierId: 3,
        items: [{ productId: 2, quantity: '2.125', purchasePrice: '10.00' }],
        payment: { purchasePaymentType: 'cash', purchasePaymentAmount: '21.25' },
        requestId: 'purchase-meter-1',
      },
    },
    res
  );

  assert.equal(res.statusCode, 201);
  const itemInsert = connection.calls.find((call) => call.sql.startsWith('INSERT INTO purchase_item'));
  assert.deepEqual(itemInsert.params, ['10.00', '2.125', 2, 55]);
  const stockUpdate = connection.calls.find((call) => call.sql.includes('UPDATE product') && call.sql.includes('productQuantity'));
  assert.deepEqual(stockUpdate.params, ['2.125', 2]);
  assert.equal(res.body.purchaseTotalAmount, 21.25);
});

test('createPurchase rejects decimal quantities for piece and carton', async () => {
  for (const unit of ['pec', 'ctn']) {
    const connection = makeConnection('purchase', { units: { 2: unit } });
    const { createPurchase } = loadController('purchaseControllers', {
      query: async () => {
        throw new Error('pool.query should not be used in createPurchase');
      },
      getConnection: async () => connection,
    });

    const res = makeRes();
    await createPurchase(
      {
        body: {
          supplierId: 3,
          items: [{ productId: 2, quantity: '1.5', purchasePrice: 100 }],
          payment: { purchasePaymentType: 'cash', purchasePaymentAmount: 100 },
          requestId: `purchase-fraction-${unit}`,
        },
      },
      res
    );
    assert.equal(res.statusCode, 400, unit);
    assert.ok(connection.calls.some((call) => call.sql === 'ROLLBACK'));
    assert.ok(!connection.calls.some((call) => call.sql.startsWith('INSERT INTO purchase_item')));
  }
});

test('createPurchase rejects an unknown product before writing anything', async () => {
  const connection = makeConnection('purchase', { missingProducts: [2] });
  const { createPurchase } = loadController('purchaseControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createPurchase');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createPurchase(
    {
      body: {
        supplierId: 3,
        items: [{ productId: 2, quantity: 1, purchasePrice: 100 }],
        payment: { purchasePaymentType: 'cash', purchasePaymentAmount: 100 },
        requestId: 'purchase-missing-product',
      },
    },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.ok(connection.calls.some((call) => call.sql === 'ROLLBACK'));
  assert.ok(!connection.calls.some((call) => call.sql.startsWith('INSERT INTO purchase')));
});

test('createPurchase never writes the product archive flag', async () => {
  const connection = makeConnection('purchase');
  const { createPurchase } = loadController('purchaseControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createPurchase');
    },
    getConnection: async () => connection,
  });

  const res = makeRes();
  await createPurchase(
    {
      body: {
        supplierId: 3,
        items: [{ productId: 2, quantity: 1, purchasePrice: 100 }],
        payment: { purchasePaymentType: 'cash', purchasePaymentAmount: 100 },
        requestId: 'purchase-no-archive',
      },
    },
    res
  );

  assert.equal(res.statusCode, 201);
  assert.ok(!connection.calls.some((call) => /isActive/i.test(call.sql)));
});

test('createPurchase releases the connection and answers 500 when the pool fails', async () => {
  const { createPurchase } = loadController('purchaseControllers', {
    query: async () => {
      throw new Error('pool.query should not be used in createPurchase');
    },
    getConnection: async () => {
      throw new Error('pool exhausted');
    },
  });

  const originalError = console.error;
  console.error = () => {};
  try {
    const res = makeRes();
    await createPurchase(
      {
        body: {
          supplierId: 3,
          items: [{ productId: 2, quantity: 1, purchasePrice: 100 }],
          payment: { purchasePaymentType: 'cash', purchasePaymentAmount: 100 },
          requestId: 'purchase-pool-down',
        },
      },
      res
    );

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, 'Server error');
  } finally {
    console.error = originalError;
  }
});
