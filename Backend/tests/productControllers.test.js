// Product writes: strict numeric validation, unit-aware quantities, unit
// locking after history exists, archive state independent of stock, and
// active-only lists/low-stock queries.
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

function makeConnection({ product, calls, updateResult = { affectedRows: 1 } }) {
  return {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (/FROM product p[\s\S]*WHERE p\.productId = \?/i.test(sql)) {
        return [[product]];
      }
      if (/UPDATE product/i.test(sql)) {
        return [updateResult];
      }
      return [[]];
    },
    beginTransaction: async () => calls.push({ sql: 'BEGIN' }),
    commit: async () => calls.push({ sql: 'COMMIT' }),
    rollback: async () => calls.push({ sql: 'ROLLBACK' }),
    release: () => calls.push({ sql: 'RELEASE' }),
  };
}

test('createProduct rejects non-numeric, empty, negative, and invalid-unit inputs', async () => {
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
    validProduct({ productUnit: 'kg' }),
    validProduct({ productUnit: 'MT' }),
    validProduct({ productUnit: 'ctn', productQuantity: '2.5' }),
  ];

  for (const body of invalidBodies) {
    const res = makeRes();
    await createProduct({ body }, res);
    assert.equal(res.statusCode, 400, JSON.stringify(body));
  }
  assert.equal(queries, 0);
});

test('createProduct defaults to piece and stores unit-aware quantities', async () => {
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
  assert.match(calls[0].sql, /productUnit/i);
  assert.ok(!/isActive/i.test(calls[0].sql), 'isActive must use the schema default, not derive from stock');
  assert.deepEqual(calls[0].params, [
    'Notebook',
    '10.50',
    '15.00',
    'Blue',
    'Stationery',
    'pec',
    '0',
    'A5 ruled',
  ]);
});

test('createProduct accepts decimal meter quantities and keeps whole units whole', async () => {
  const calls = [];
  const { createProduct } = loadController({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [{ insertId: 1 }];
    },
  });

  const meter = makeRes();
  await createProduct({ body: validProduct({ productUnit: 'mt', productQuantity: '2.125' }) }, meter);
  assert.equal(meter.statusCode, 201);
  assert.deepEqual(calls[0].params.slice(5, 7), ['mt', '2.125']);

  const carton = makeRes();
  await createProduct({ body: validProduct({ productUnit: 'ctn', productQuantity: '3' }) }, carton);
  assert.equal(carton.statusCode, 201);
  assert.deepEqual(calls[1].params.slice(5, 7), ['ctn', '3']);
});

test('updateProduct validates input and refuses archived products', async () => {
  const calls = [];
  const connection = makeConnection({
    product: { productUnit: 'pec', isActive: 0, saleHistory: 0, purchaseHistory: 0 },
    calls,
  });
  const { updateProduct } = loadController({
    getConnection: async () => connection,
  });

  const bad = makeRes();
  await updateProduct({ params: { id: '9' }, body: validProduct({ productSellingPrice: 'x' }) }, bad);
  assert.equal(bad.statusCode, 400);

  const archived = makeRes();
  await updateProduct({ params: { id: '9' }, body: validProduct() }, archived);
  assert.equal(archived.statusCode, 404);
  assert.ok(!calls.some((call) => /UPDATE product/i.test(call.sql)));
});

test('updateProduct preserves the current unit when the body omits it', async () => {
  const calls = [];
  const connection = makeConnection({
    product: { productUnit: 'mt', isActive: 1, saleHistory: 1, purchaseHistory: 1 },
    calls,
  });
  const { updateProduct } = loadController({
    getConnection: async () => connection,
  });

  const res = makeRes();
  await updateProduct({ params: { id: '9' }, body: validProduct({ productQuantity: '2.5' }) }, res);

  assert.equal(res.statusCode, 200);
  const update = calls.find((call) => /UPDATE product/i.test(call.sql));
  assert.ok(update, 'expected an UPDATE query');
  assert.deepEqual(update.params.slice(5, 7), ['mt', '2.5']);
});

test('updateProduct rejects a unit change once purchase or sale history exists', async () => {
  for (const history of [
    { saleHistory: 1, purchaseHistory: 0 },
    { saleHistory: 0, purchaseHistory: 1 },
  ]) {
    const calls = [];
    const connection = makeConnection({
      product: { productUnit: 'pec', isActive: 1, ...history },
      calls,
    });
    const { updateProduct } = loadController({
      getConnection: async () => connection,
    });

    const res = makeRes();
    await updateProduct(
      { params: { id: '9' }, body: validProduct({ productUnit: 'mt', productQuantity: '2.5' }) },
      res
    );

    assert.equal(res.statusCode, 409);
    assert.ok(!calls.some((call) => /UPDATE product/i.test(call.sql)));
    assert.ok(calls.some((call) => call.sql === 'ROLLBACK'));
  }
});

test('updateProduct allows a unit change when the product has no history', async () => {
  const calls = [];
  const connection = makeConnection({
    product: { productUnit: 'pec', isActive: 1, saleHistory: 0, purchaseHistory: 0 },
    calls,
  });
  const { updateProduct } = loadController({
    getConnection: async () => connection,
  });

  const res = makeRes();
  await updateProduct(
    { params: { id: '9' }, body: validProduct({ productUnit: 'mt', productQuantity: '2.125' }) },
    res
  );

  assert.equal(res.statusCode, 200);
  const update = calls.find((call) => /UPDATE product/i.test(call.sql));
  assert.deepEqual(update.params.slice(5, 7), ['mt', '2.125']);
  assert.ok(calls.some((call) => call.sql === 'COMMIT'));
});

test('updateProduct rejects an invalid unit before opening a transaction', async () => {
  let connections = 0;
  const { updateProduct } = loadController({
    getConnection: async () => {
      connections += 1;
      return makeConnection({ product: {}, calls: [] });
    },
  });

  const res = makeRes();
  await updateProduct({ params: { id: '9' }, body: validProduct({ productUnit: 'kg' }) }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(connections, 0);
});

test('product reads return productUnit and a boolean unitLocked flag', async () => {
  const calls = [];
  const rows = [
    { productId: 1, productUnit: 'pec', unitLocked: 1 },
    { productId: 2, productUnit: 'mt', unitLocked: 0 },
  ];
  const { getAllProducts, getProductById } = loadController({
    query: async (sql) => {
      calls.push(sql);
      return [rows];
    },
  });

  const list = makeRes();
  await getAllProducts({ query: {} }, list);
  assert.equal(list.body[0].unitLocked, true);
  assert.equal(list.body[1].unitLocked, false);
  assert.match(calls[0], /EXISTS\s*\(.*sale_item/i);
  assert.match(calls[0], /EXISTS\s*\(.*purchase_item/i);
  assert.match(calls[0], /AS unitLocked/i);

  const one = makeRes();
  await getProductById({ params: { id: '1' } }, one);
  assert.equal(one.body.unitLocked, true);
  assert.match(calls[1], /WHERE p\.productId = \?/i);
  assert.match(calls[1], /AS unitLocked/i);
});

test('getProductById returns 404 when the product does not exist', async () => {
  const { getProductById } = loadController({
    query: async () => [[]],
  });

  const res = makeRes();
  await getProductById({ params: { id: '404' } }, res);
  assert.equal(res.statusCode, 404);
});

test('deleteProduct archives and restoreProduct reactivates without deleting rows', async () => {
  const calls = [];
  const { deleteProduct, restoreProduct, getAllProducts, getLowStockProducts } = loadController({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return /SELECT/i.test(sql) ? [[]] : [{ affectedRows: 1 }];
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
  assert.match(calls[3].sql, /productUnit/i);
});

test('sales product reads strip productPurchasingPrice while owner reads keep it', async () => {
  const rows = [
    {
      productId: 1,
      productName: 'Notebook',
      productPurchasingPrice: 10.5,
      productSellingPrice: 15,
      productQuantity: 5,
      productUnit: 'pec',
      unitLocked: 0,
    },
  ];
  const { getAllProducts, getProductById, getLowStockProducts } = loadController({
    async query() {
      return [rows];
    },
  });

  const ownerList = makeRes();
  await getAllProducts({ query: {}, session: { role: 'owner' } }, ownerList);
  assert.equal(ownerList.body[0].productPurchasingPrice, 10.5);

  const salesList = makeRes();
  await getAllProducts({ query: {}, session: { role: 'sales' } }, salesList);
  assert.equal(salesList.statusCode, 200);
  assert.equal(salesList.body[0].productPurchasingPrice, undefined);
  assert.ok(!('productPurchasingPrice' in salesList.body[0]));
  assert.equal(salesList.body[0].productSellingPrice, 15);
  assert.equal(salesList.body[0].unitLocked, false);

  const salesOne = makeRes();
  await getProductById({ params: { id: '1' }, session: { role: 'sales' } }, salesOne);
  assert.equal(salesOne.statusCode, 200);
  assert.ok(!('productPurchasingPrice' in salesOne.body));

  const ownerOne = makeRes();
  await getProductById({ params: { id: '1' }, session: { role: 'owner' } }, ownerOne);
  assert.equal(ownerOne.body.productPurchasingPrice, 10.5);

  const salesLow = makeRes();
  await getLowStockProducts({ query: {}, session: { role: 'sales' } }, salesLow);
  assert.ok(!('productPurchasingPrice' in salesLow.body[0]));

  const ownerLow = makeRes();
  await getLowStockProducts({ query: {}, session: { role: 'owner' } }, ownerLow);
  assert.equal(ownerLow.body[0].productPurchasingPrice, 10.5);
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
