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

function loadController(dbMock) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, '../Src/Controllers/saleCreditControllers.js');
  delete require.cache[dbPath];
  delete require.cache[controllerPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: dbMock };
  return require(controllerPath);
}

test('getCustomerOutstandingDebt sums only positive unpaid credit for the customer', async () => {
  const calls = [];
  const { getCustomerOutstandingDebt } = loadController({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [[{ outstandingDebt: '28020.00' }]];
    },
  });

  const res = makeRes();
  await getCustomerOutstandingDebt({ params: { customerId: '7' } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { customerId: 7, outstandingDebt: 28020 });
  assert.match(calls[0].sql, /COALESCE\(\s*SUM\(\s*saleCreditAmount\s*\)\s*,\s*0\s*\)/i);
  assert.match(calls[0].sql, /FROM sale_credit/i);
  assert.match(calls[0].sql, /customerId = \?/i);
  assert.match(calls[0].sql, /saleCreditAmount\s*>\s*0/i);
  assert.deepEqual(calls[0].params, ['7']);
});

test('getCustomerOutstandingDebt returns zero for a customer with no open credit', async () => {
  const { getCustomerOutstandingDebt } = loadController({
    query: async () => [[{ outstandingDebt: '0' }]],
  });

  const res = makeRes();
  await getCustomerOutstandingDebt({ params: { customerId: '9' } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { customerId: 9, outstandingDebt: 0 });
});

test('outstanding route is registered before the generic :id route', () => {
  const routerSource = fs.readFileSync(
    path.resolve(__dirname, '../Src/Routes/saleCreditRouter.js'),
    'utf8'
  );
  const outstandingIndex = routerSource.indexOf("/outstanding/:customerId");
  const genericIndex = routerSource.indexOf("router.get('/:id'");
  assert.ok(outstandingIndex > -1, 'outstanding route must be registered');
  assert.ok(
    genericIndex === -1 || outstandingIndex < genericIndex,
    'outstanding route must be registered before /:id'
  );
});
