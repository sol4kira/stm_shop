// Credit controllers: original/paid/remaining fields, payment dates instead of
// due dates, clamped pagination, outstanding dashboard lists, and routes.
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

const LAST_PAYMENT_DATE_SQL =
  /DATE_FORMAT\(\s*MAX\(\s*\w+\.saleCreditPaymentDate\s*\)\s*,\s*'%Y-%m-%d'\s*\)\s+AS\s+lastPaymentDate/i;
const PURCHASE_LAST_PAYMENT_DATE_SQL =
  /DATE_FORMAT\(\s*MAX\(\s*\w+\.purchaseCreditPaymentDate\s*\)\s*,\s*'%Y-%m-%d'\s*\)\s+AS\s+lastPaymentDate/i;

test('sale credit list exposes original, paid, record date, and latest payment date without due dates', async () => {
  const calls = [];
  const { getSaleCredit } = loadController('saleCreditControllers', {
    query: async (sql) => {
      calls.push(sql);
      return [[
        { saleCreditId: 1, saleDate: '2026-12-01', lastPaymentDate: '2026-12-05' },
        { saleCreditId: 2, saleDate: '2026-12-02', lastPaymentDate: null },
      ]];
    },
  });

  const res = makeRes();
  await getSaleCredit({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body[0].lastPaymentDate, '2026-12-05');
  assert.equal(res.body[1].lastPaymentDate, null);
  assert.match(calls[0], /saleCreditOriginalAmount/);
  assert.match(calls[0], /saleCreditPaidAmount/);
  assert.match(calls[0], LAST_PAYMENT_DATE_SQL);
  assert.match(calls[0], /DATE_FORMAT\(\s*s?\.?saleDate\s*,\s*'%Y-%m-%d'\s*\)\s+AS\s+saleDate/i);
  assert.match(calls[0], /LEFT JOIN sale/i);
  assert.match(calls[0], /ORDER BY/i);
  assert.doesNotMatch(calls[0], /DueDate/i);
});

test('purchase credit list exposes original, paid, record date, and latest payment date without due dates', async () => {
  const calls = [];
  const { getPurchaseCredit } = loadController('purchaseCreditControllers', {
    query: async (sql) => {
      calls.push(sql);
      return [[
        { purchaseCreditId: 1, purchaseDate: '2026-12-01', lastPaymentDate: '2026-12-05' },
        { purchaseCreditId: 2, purchaseDate: '2026-12-02', lastPaymentDate: null },
      ]];
    },
  });

  const res = makeRes();
  await getPurchaseCredit({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body[0].lastPaymentDate, '2026-12-05');
  assert.equal(res.body[1].lastPaymentDate, null);
  assert.match(calls[0], /purchaseCreditOriginalAmount/);
  assert.match(calls[0], /purchaseCreditPaidAmount/);
  assert.match(calls[0], PURCHASE_LAST_PAYMENT_DATE_SQL);
  assert.match(calls[0], /DATE_FORMAT\(\s*p?\.?purchaseDate\s*,\s*'%Y-%m-%d'\s*\)\s+AS\s+purchaseDate/i);
  assert.match(calls[0], /LEFT JOIN purchase/i);
  assert.match(calls[0], /ORDER BY/i);
  assert.doesNotMatch(calls[0], /DueDate/i);
});

test('credit detail queries use payment and record dates without due dates', async () => {
  const saleCreditCalls = [];
  const saleCredit = loadController('saleCreditControllers', {
    query: async (sql) => {
      saleCreditCalls.push(sql);
      return sql.includes('FROM sale_credit WHERE') || sql.includes('FROM sale_credit sc\r\n            WHERE') || /WHERE sc\.saleCreditId = \?/i.test(sql)
        ? [[{ saleCreditId: 7, lastPaymentDate: null, saleDate: '2026-12-01' }]]
        : [[{ saleCreditId: 7, lastPaymentDate: '2026-12-05', saleDate: '2026-12-01' }]];
    },
  });

  const detailRes = makeRes();
  await saleCredit.getSaleCreditById({ params: { id: '7' } }, detailRes);
  assert.equal(detailRes.body.lastPaymentDate, null);
  assert.equal(detailRes.body.saleDate, '2026-12-01');
  assert.match(saleCreditCalls[0], LAST_PAYMENT_DATE_SQL);
  assert.match(saleCreditCalls[0], /saleDate/i);
  assert.doesNotMatch(saleCreditCalls[0], /DueDate/i);

  const customerRes = makeRes();
  await saleCredit.getSaleCreditByCustomerId({ params: { customerId: '3' } }, customerRes);
  assert.equal(customerRes.body[0].lastPaymentDate, '2026-12-05');
  assert.match(saleCreditCalls[1], LAST_PAYMENT_DATE_SQL);
  assert.match(saleCreditCalls[1], /LEFT JOIN sale/i);
  assert.doesNotMatch(saleCreditCalls[1], /DueDate/i);

  const purchaseCreditCalls = [];
  const purchaseCredit = loadController('purchaseCreditControllers', {
    query: async (sql) => {
      purchaseCreditCalls.push(sql);
      return [[{ purchaseCreditId: 8, lastPaymentDate: '2026-12-05', purchaseDate: '2026-12-01' }]];
    },
  });

  const purchaseDetailRes = makeRes();
  await purchaseCredit.getPurchaseCreditById({ params: { id: '8' } }, purchaseDetailRes);
  assert.equal(purchaseDetailRes.body.lastPaymentDate, '2026-12-05');
  assert.match(purchaseCreditCalls[0], PURCHASE_LAST_PAYMENT_DATE_SQL);
  assert.match(purchaseCreditCalls[0], /purchaseDate/i);
  assert.doesNotMatch(purchaseCreditCalls[0], /DueDate/i);

  const supplierRes = makeRes();
  await purchaseCredit.getPurchaseCreditBySupplierId({ params: { supplierId: '4' } }, supplierRes);
  assert.equal(supplierRes.body[0].lastPaymentDate, '2026-12-05');
  assert.match(purchaseCreditCalls[1], PURCHASE_LAST_PAYMENT_DATE_SQL);
  assert.match(purchaseCreditCalls[1], /LEFT JOIN purchase/i);
  assert.doesNotMatch(purchaseCreditCalls[1], /DueDate/i);
});

test('customer credit report details clamp invalid page and limit values and use payment and record dates', async () => {
  const calls = [];
  const { getCustomerCreditsReportDetails } = loadController('saleCreditControllers', {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (/COUNT\(\*\)/i.test(sql)) return [[{ totalRows: 250 }]];
      return [[{ customerName: 'Abebe', saleDate: '2026-12-01', lastPaymentDate: null }]];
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
  assert.match(calls[0].sql, LAST_PAYMENT_DATE_SQL);
  assert.match(calls[0].sql, /saleDate/i);
  assert.doesNotMatch(calls[0].sql, /DueDate/i);
  assert.equal(bad.body.rows[0].lastPaymentDate, null);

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

test('dashboard credit endpoints return outstanding credits with party, remaining, and record ids', async () => {
  const saleCalls = [];
  const { getDashboardCustomerCredit } = loadController('saleCreditControllers', {
    query: async (sql) => {
      saleCalls.push(sql);
      return [[{ saleCreditId: 1, customerName: 'Abebe', saleCreditAmount: '120.00', saleId: 5 }]];
    },
  });
  const saleRes = makeRes();
  await getDashboardCustomerCredit({}, saleRes);
  assert.equal(saleRes.statusCode, 200);
  assert.equal(saleRes.body[0].customerName, 'Abebe');
  assert.equal(saleRes.body[0].saleCreditAmount, '120.00');
  assert.equal(saleRes.body[0].saleId, 5);
  assert.match(saleCalls[0], /saleCreditId/);
  assert.match(saleCalls[0], /customerName/);
  assert.match(saleCalls[0], /saleCreditAmount/);
  assert.match(saleCalls[0], /saleId/);
  assert.match(saleCalls[0], /WHERE\s+sc\.saleCreditAmount\s*>\s*0/i);
  assert.match(saleCalls[0], /ORDER BY/i);
  assert.doesNotMatch(saleCalls[0], /DueDate/i);

  const purchaseCalls = [];
  const { getDashboardSupplierCredit } = loadController('purchaseCreditControllers', {
    query: async (sql) => {
      purchaseCalls.push(sql);
      return [[{ purchaseCreditId: 1, supplierName: 'Kebede', purchaseCreditAmount: '80.00', purchaseId: 6 }]];
    },
  });
  const purchaseRes = makeRes();
  await getDashboardSupplierCredit({}, purchaseRes);
  assert.equal(purchaseRes.statusCode, 200);
  assert.equal(purchaseRes.body[0].supplierName, 'Kebede');
  assert.equal(purchaseRes.body[0].purchaseCreditAmount, '80.00');
  assert.equal(purchaseRes.body[0].purchaseId, 6);
  assert.match(purchaseCalls[0], /purchaseCreditId/);
  assert.match(purchaseCalls[0], /supplierName/);
  assert.match(purchaseCalls[0], /purchaseCreditAmount/);
  assert.match(purchaseCalls[0], /purchaseId/);
  assert.match(purchaseCalls[0], /WHERE\s+pc\.purchaseCreditAmount\s*>\s*0/i);
  assert.match(purchaseCalls[0], /ORDER BY/i);
  assert.doesNotMatch(purchaseCalls[0], /DueDate/i);
});

test('credit payment history keeps formatted payment dates in chronological order', async () => {
  const calls = [];
  const { getSaleCreditPayments } = loadController('saleCreditControllers', {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [[{ saleCreditPaymentId: 1, saleCreditPaymentAmount: '5.00', paymentDate: '2026-12-05' }]];
    },
  });
  const saleRes = makeRes();
  await getSaleCreditPayments({ params: { creditId: '7' } }, saleRes);
  assert.equal(saleRes.statusCode, 200);
  assert.equal(saleRes.body[0].paymentDate, '2026-12-05');
  assert.match(calls[0].sql, /DATE_FORMAT\(\s*saleCreditPaymentDate\s*,\s*'%Y-%m-%d'\s*\)\s+AS\s+paymentDate/i);
  assert.match(calls[0].sql, /ORDER BY\s+saleCreditPaymentId\s+ASC/i);

  const purchaseCalls = [];
  const { getPurchaseCreditPayments } = loadController('purchaseCreditControllers', {
    query: async (sql, params) => {
      purchaseCalls.push({ sql, params });
      return [[{ purchaseCreditPaymentId: 1, purchaseCreditPaymentAmount: '5.00', paymentDate: '2026-12-05' }]];
    },
  });
  const purchaseRes = makeRes();
  await getPurchaseCreditPayments({ params: { creditId: '8' } }, purchaseRes);
  assert.equal(purchaseRes.statusCode, 200);
  assert.equal(purchaseRes.body[0].paymentDate, '2026-12-05');
  assert.match(purchaseCalls[0].sql, /DATE_FORMAT\(\s*purchaseCreditPaymentDate\s*,\s*'%Y-%m-%d'\s*\)\s+AS\s+paymentDate/i);
  assert.match(purchaseCalls[0].sql, /ORDER BY\s+purchaseCreditPaymentId\s+ASC/i);
});

test('credit controllers contain no due-date references', () => {
  for (const name of ['saleCreditControllers', 'purchaseCreditControllers']) {
    const source = fs.readFileSync(
      path.resolve(__dirname, `../Src/Controllers/${name}.js`),
      'utf8'
    );
    assert.doesNotMatch(source, /DueDate|due[-_ ]?date/i, name);
  }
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
