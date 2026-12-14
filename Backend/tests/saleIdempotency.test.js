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

test('createSale is idempotent for same requestId and does not double-write (AC-09)', async () => {
  const calls = [];
  const connection = {
    beginTransaction: async () => calls.push('begin'),
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM sale') && sql.includes('requestId') && sql.includes('FOR UPDATE')) {
        return [[{ saleId: 55, saleTotalAmount: 500 }]];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
  };

  const { createSale } = loadController({ connection });
  const req = {
    body: {
      customerId: 1,
      items: [{ productId: 9, quantity: 5, salePrice: 100 }],
      payment: { salePaymentType: 'cash', salePaymentAmount: 500 },
      credit: { saleCreditAmount: 0, saleCreditDueDate: null },
      requestId: 'sale-req-1',
    },
  };
  const res = makeRes();

  await createSale(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.idempotent, true);
  assert.equal(res.body.saleId, 55);
  assert.ok(calls.includes('commit'));
  assert.ok(!calls.some((c) => c.sql && c.sql.startsWith('INSERT INTO sale_item')));
  assert.ok(!calls.some((c) => c.sql && c.sql.includes('UPDATE product')));
});
