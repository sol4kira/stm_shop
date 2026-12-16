// customerId 0 is a system record (the walk-in customer). It must never be
// renamed or deleted, and the guard must fire before any SQL runs.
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

function loadCustomerController(query) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, '../Src/Controllers/customerControllers.js');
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

for (const [name, request] of [
  ['updateCustomer', { params: { id: '0' }, body: { customerName: 'Hijack', customerPhoneNumber: '0912345678' } }],
  ['deleteCustomer', { params: { id: '0' }, body: {} }],
]) {
  test(`${name} refuses to touch the walk-in sentinel before querying the database`, async () => {
    let queries = 0;
    const controller = loadCustomerController(async () => {
      queries += 1;
      return [{ affectedRows: 1 }];
    });

    const res = makeRes();
    await controller[name](request, res);

    assert.equal(res.statusCode, 400);
    assert.match(String(res.body.message || ''), /walk-in/i);
    assert.equal(queries, 0, 'the guard must run before SQL');
  });
}
