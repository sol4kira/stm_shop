const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function makeRes() {
  return { statusCode: 200, body: undefined, status(code){this.statusCode=code; return this;}, json(payload){this.body=payload; return this;} };
}
function loadController({ connection }) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, '../Src/Controllers/purchaseControllers.js');
  delete require.cache[dbPath]; delete require.cache[controllerPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: async()=>{throw new Error('pool.query should not be used in createPurchase');}, getConnection: async()=>connection } };
  return require(controllerPath);
}

test('createPurchase is idempotent for same requestId and does not double-write (AC-09)', async () => {
  const calls = [];
  const connection = {
    beginTransaction: async () => calls.push('begin'),
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM purchase') && sql.includes('requestId') && sql.includes('FOR UPDATE')) {
        return [[{ purchaseId: 88, purchaseTotalAmount: 500 }]];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
  };
  const { createPurchase } = loadController({ connection });
  const req = { body: { supplierId: 1, items: [{ productId: 2, quantity: 5, purchasePrice: 100 }], payment: { purchasePaymentType: 'cash', purchasePaymentAmount: 500 }, credit: { purchaseCreditAmount: 0, purchaseCreditDueDate: null }, requestId: 'pur-req-1' } };
  const res = makeRes();
  await createPurchase(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.idempotent, true);
  assert.equal(res.body.purchaseId, 88);
  assert.ok(calls.includes('commit'));
  assert.ok(!calls.some((c) => c.sql && c.sql.startsWith('INSERT INTO purchase_item')));
  assert.ok(!calls.some((c) => c.sql && c.sql.includes('UPDATE product')));
});
