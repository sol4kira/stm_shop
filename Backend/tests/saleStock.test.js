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

test('createSale rolls back and returns 409 when stock guard rejects an item (F-01/AC-03)', async () => {
  const calls = [];
  const connection = {
    beginTransaction: async () => calls.push('begin'),
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM sale') && sql.includes('requestId') && sql.includes('FOR UPDATE')) {
        return [[]];
      }
      if (/SELECT productId, productUnit FROM product WHERE productId = \? FOR UPDATE/i.test(sql)) {
        return [[{ productId: 9, productUnit: 'pec' }]];
      }
      if (sql.startsWith('INSERT INTO sale (saleTotalAmount,customerId,requestId)')) {
        return [{ insertId: 55 }];
      }
      if (sql.startsWith('INSERT INTO sale_item')) {
        return [{ insertId: 1 }];
      }
      if (sql.includes('UPDATE product') && sql.includes('productQuantity = productQuantity - ?')) {
        // stock guard failed (insufficient stock / concurrent decrement)
        return [{ affectedRows: 0 }];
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
      requestId: 'sale-req-stock-1',
    },
  };
  const res = makeRes();

  await createSale(req, res);

  assert.equal(res.statusCode, 409);
  assert.match(String(res.body.message || ''), /insufficient stock|stock/i);
  assert.ok(calls.includes('begin'));
  assert.ok(calls.includes('rollback'));
  assert.ok(!calls.includes('commit'));
  assert.ok(calls.includes('release'));
  // no payment / total update / credit insert should happen
  assert.ok(!calls.some((c) => c.sql && c.sql.startsWith('INSERT INTO sale_payment')));
  assert.ok(!calls.some((c) => c.sql && c.sql.startsWith('UPDATE sale SET saleTotalAmount')));
});
