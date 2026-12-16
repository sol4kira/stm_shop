// Credit controllers: original/paid/remaining fields, clamped pagination,
// consistent response shapes, and the unified /payments + /report-details
// routes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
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

test('sale credit list exposes the original amount, paid amount, and due date', async () => {
  const calls = [];
  const { getSaleCredit } = loadController('saleCreditControllers', {
    query: async (sql) => {
      calls.push(sql);
      return [[{ saleCreditId: 1 }]];
    },
  });

  const res = makeRes();
  await getSaleCredit({}, res);

  assert.equal(res.statusCode, 200);
  assert.match(calls[0], /saleCreditOriginalAmount/);
  assert.match(calls[0], /saleCreditPaidAmount/);
  assert.match(calls[0], /saleCreditDueDate/);
  assert.match(calls[0], /ORDER BY/i);
});

test('purchase credit list exposes the original amount, paid amount, and due date', async () => {
  const calls = [];
  const { getPurchaseCredit } = loadController('purchaseCreditControllers', {
    query: async (sql) => {
      calls.push(sql);
      return [[{ purchaseCreditId: 1 }]];
    },
  });

  await getPurchaseCredit({}, makeRes());

  assert.match(calls[0], /purchaseCreditOriginalAmount/);
  assert.match(calls[0], /purchaseCreditPaidAmount/);
  assert.match(calls[0], /purchaseCreditDueDate/);
  assert.match(calls[0], /ORDER BY/i);
});

test('customer credit report details clamp invalid page and limit values', async () => {
  const calls = [];
  const { getCustomerCreditsReportDetails } = loadController('saleCreditControllers', {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (/COUNT\(\*\)/i.test(sql)) return [[{ totalRows: 250 }]];
      return [[{ customerName: 'Abebe' }]];
    },
  });

  const bad = makeRes();
  await getCustomerCreditsReportDetails(
    { query: { page: 'abc', limit: '999999' } },
    bad
  );
  assert.equal(bad.statusCode, 200);
  assert.equal(bad.body.currentPage, 1);
  assert.deepEqual(calls[0].params, [100, 0]);

  const negative = makeRes();
  await getCustomerCreditsReportDetails(
    { query: { page: '-3', limit: '0' } },
    negative
  );
  assert.equal(negative.body.currentPage, 1);
  assert.deepEqual(calls[2].params, [10, 0]);
  assert.equal(negative.body.totalPages, 25);
});

test('getSaleCreditById returns the row directly and 404s when missing', async () => {
  const { getSaleCreditById } = loadController('saleCreditControllers', {
    query: async () => [[{ saleCreditId: 3, saleCreditAmount: 50 }]],
  });
  const res = makeRes();
  await getSaleCreditById({ params: { id: '3' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.saleCreditId, 3);

  const { getSaleCreditById: missingLookup } = loadController('saleCreditControllers', {
    query: async () => [[]],
  });
  const missing = makeRes();
  await missingLookup({ params: { id: '404' } }, missing);
  assert.equal(missing.statusCode, 404);
});

test('credit report detail and payment routes exist for both ledgers', () => {
  const saleRouter = fs.readFileSync(
    path.resolve(__dirname, '../Src/Routes/saleCreditRouter.js'),
    'utf8'
  );
  const purchaseRouter = fs.readFileSync(
    path.resolve(__dirname, '../Src/Routes/purchaseCreditRouter.js'),
    'utf8'
  );

  assert.match(saleRouter, /'\/report-details'/);
  assert.match(saleRouter, /'\/:creditId\/payments'/);
  assert.match(purchaseRouter, /'\/:creditId\/payments'/);
  assert.match(purchaseRouter, /getPurchaseCreditPayments/);
});
