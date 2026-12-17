// The sales and purchases lists search and sort by customer/supplier name, so
// the list queries must actually return those names. These tests mock the pool
// and assert the SQL contract without needing a database.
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

function loadController(name, query) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, `../Src/Controllers/${name}.js`);
  delete require.cache[dbPath];
  delete require.cache[controllerPath];

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { query: async (sql, params) => query(sql, params) },
  };

  return require(controllerPath);
}

test('getAllSale returns the customer name and lists the newest sale first', async () => {
  const calls = [];
  const { getAllSale } = loadController('salesControllers', async (sql) => {
    calls.push(sql);
    return [[{ saleId: 7, customerName: 'Walk-in Customer' }]];
  });

  const res = makeRes();
  await getAllSale({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /LEFT JOIN\s+customer/i);
  assert.match(calls[0], /customerName/);
  assert.match(calls[0], /ORDER BY\s+s\.saleId\s+DESC/i);
  assert.match(calls[0], /AS salePaidAmount/);
  assert.match(calls[0], /AS saleCreditRemaining/);
  assert.equal(res.body[0].customerName, 'Walk-in Customer');
});

test('getAllPurchase returns the supplier name and lists the newest purchase first', async () => {
  const calls = [];
  const { getAllPurchase } = loadController('purchaseControllers', async (sql) => {
    calls.push(sql);
    return [[{ purchaseId: 5, supplierName: 'Bole Wholesale' }]];
  });

  const res = makeRes();
  await getAllPurchase({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /LEFT JOIN\s+supplier/i);
  assert.match(calls[0], /supplierName/);
  assert.match(calls[0], /ORDER BY\s+p\.purchaseId\s+DESC/i);
  assert.equal(res.body[0].supplierName, 'Bole Wholesale');
});

// A walk-in sale stores customerId 0, so the list query must use LEFT JOIN and
// never drop a sale whose customer lookup is unavailable.
test('the sales list keeps walk-in rows by using LEFT JOIN', async () => {
  const calls = [];
  const { getAllSale } = loadController('salesControllers', async (sql) => {
    calls.push(sql);
    return [[]];
  });

  await getAllSale({}, makeRes());
  assert.match(calls[0], /FROM\s+sale\s+s/i);
  assert.match(calls[0], /LEFT\s+JOIN\s+customer/i);
  assert.doesNotMatch(calls[0], /INNER\s+JOIN\s+customer/i);
});
