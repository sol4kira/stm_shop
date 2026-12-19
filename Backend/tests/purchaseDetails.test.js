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

function loadController(dbMock) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, '../Src/Controllers/purchaseControllers.js');
  delete require.cache[dbPath];
  delete require.cache[controllerPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: dbMock };
  return require(controllerPath);
}

test('getPurchaseById returns product units and formatted payment and credit-payment dates', async () => {
  const calls = [];
  const { getPurchaseById } = loadController({
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (/FROM purchase\s+WHERE purchaseId = \?/i.test(sql)) {
        return [[{ purchaseId: 7, purchaseDate: '2026-12-01' }]];
      }
      if (/FROM purchase_item/i.test(sql)) {
        return [[{ ProductId: 2, quantity: '2.125', productUnit: 'mt' }]];
      }
      if (/FROM purchase_payment/i.test(sql)) {
        return [[{
          purchasePaymentType: 'credit',
          purchasePaymentAmount: '10.00',
          purchasePaymentDate: '2026-12-01',
        }]];
      }
      if (/FROM purchase_credit_payment/i.test(sql)) {
        return [[{
          purchaseCreditPaymentId: 9,
          purchaseCreditPaymentAmount: '5.00',
          paymentDate: '2026-12-05',
        }]];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  });

  const res = makeRes();
  await getPurchaseById({ params: { id: '7' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.items[0].productUnit, 'mt');
  assert.equal(res.body.payment[0].purchasePaymentDate, '2026-12-01');
  assert.equal(res.body.creditPayments[0].paymentDate, '2026-12-05');

  const itemQuery = calls.find((call) => /FROM purchase_item/i.test(call.sql)).sql;
  assert.match(itemQuery, /JOIN\s+product/i);
  assert.match(itemQuery, /productUnit/i);

  const paymentQuery = calls.find((call) => /FROM purchase_payment/i.test(call.sql)).sql;
  assert.match(
    paymentQuery,
    /DATE_FORMAT\(\s*purchasePaymentDate\s*,\s*'%Y-%m-%d'\s*\)\s+AS\s+purchasePaymentDate/i
  );

  const creditPaymentQuery = calls.find((call) => /FROM purchase_credit_payment/i.test(call.sql)).sql;
  assert.match(
    creditPaymentQuery,
    /DATE_FORMAT\(\s*\w*\.?purchaseCreditPaymentDate\s*,\s*'%Y-%m-%d'\s*\)\s+AS\s+paymentDate/i
  );
  assert.match(creditPaymentQuery, /purchase_credit/i);
});
