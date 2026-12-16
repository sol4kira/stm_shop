// Product writes: strict numeric validation, archive state independent of
// stock, soft archive/restore, and active-only lists/low-stock queries.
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
  const controllerPath = path.resolve(__dirname, '../Src/Controllers/productControllers.js');
  delete require.cache[dbPath];
  delete require.cache[controllerPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: dbMock };
  return require(controllerPath);
}

function validProduct(overrides = {}) {
  return {
    productName: '  Notebook ',
    productType: 'Stationery',
    productPurchasingPrice: 10.5,
    productSellingPrice: 15,
    productQuantity: 0,
    productDescription: 'A5 ruled',
    color: 'Blue',
    ...overrides,
  };
}

test('createProduct rejects non-numeric, empty, negative, and fractional inputs', async () => {
  let queries = 0;
  const { createProduct } = loadController({
    query: async () => {
      queries += 1;
      return [{ insertId: 1 }];
    },
  });

  const invalidBodies = [
    validProduct({ productPurchasingPrice: 'abc' }),
    validProduct({ productSellingPrice: '' }),
    validProduct({ productQuantity: 'many' }),
    validProduct({ productQuantity: -1 }),
    validProduct({ productQuantity: 1.5 }),
    validProduct({ productPurchasingPrice: -2 }),
    validProduct({ productName: '   ' }),
    validProduct({ productType: '' }),
  ];

  for (const body of invalidBodies) {
    const res = makeRes();
    await createProduct({ body }, res);
    assert.equal(res.statusCode, 400, JSON.stringify(body));
  }
  assert.equal(queries, 0);
});

test('createProduct always creates active products even when quantity is zero', async () => {
  const calls = [];
  const { createProduct } = loadController({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [{ insertId: 33 }];
    },
  });

  const res = makeRes();
  await createProduct({ body: validProduct({ productQuantity: 0 }) }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.productId, 33);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /INSERT INTO product/i);
  assert.ok(!/isActive/i.test(calls[0].sql), 'isActive must use the schema default, not derive from stock');
  assert.deepEqual(calls[0].params, [
    'Notebook',
    '10.50',
    '15.00',
    'Blue',
    'Stationery',
    0,
    'A5 ruled',
  ]);
});

test('updateProduct validates input and refuses archived products', async () => {
  const calls = [];
  const { updateProduct } = loadController({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
  });

  const bad = makeRes();
  await updateProduct({ params: { id: '9' }, body: validProduct({ productSellingPrice: 'x' }) }, bad);
  assert.equal(bad.statusCode, 400);
  assert.equal(calls.length, 0);

  const ok = makeRes();
  await updateProduct({ params: { id: '9' }, body: validProduct() }, ok);
  assert.equal(ok.statusCode, 200);
  assert.match(calls[0].sql, /WHERE productId = \? AND isActive = 1/i);
});

test('deleteProduct archives and restoreProduct reactivates without deleting rows', async () => {
  const calls = [];
  const { deleteProduct, restoreProduct, getAllProducts, getLowStockProducts } = loadController({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
  });

  const archived = makeRes();
  await deleteProduct({ params: { id: '5' } }, archived);
  assert.equal(archived.statusCode, 200);
  assert.match(calls[0].sql, /UPDATE product SET isActive = 0/i);
  assert.doesNotMatch(calls[0].sql, /DELETE FROM/i);

  const restored = makeRes();
  await restoreProduct({ params: { id: '5' } }, restored);
  assert.equal(restored.statusCode, 200);
  assert.match(calls[1].sql, /UPDATE product SET isActive = 1/i);

  await getAllProducts({ query: {} }, makeRes());
  assert.match(calls[2].sql, /isActive\s*=\s*1/i);

  await getLowStockProducts({ query: {} }, makeRes());
  assert.match(calls[3].sql, /isActive\s*=\s*1/i);
  assert.match(calls[3].sql, /productQuantity < 10/i);
});

test('getAllProducts can include archived rows when asked', async () => {
  const calls = [];
  const { getAllProducts } = loadController({
    query: async (sql) => {
      calls.push(sql);
      return [[]];
    },
  });

  await getAllProducts({ query: {} }, makeRes());
  await getAllProducts({ query: { includeArchived: 'true' } }, makeRes());

  assert.match(calls[0], /isActive\s*=\s*1/i);
  assert.doesNotMatch(calls[1], /isActive\s*=\s*1/i);
});
