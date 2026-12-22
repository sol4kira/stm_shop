// Party (customer/supplier) write paths: server-generated ids, phone
// normalization, validation on create and update, archive/restore instead of
// hard deletes, and active-only lists by default.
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

function loadController(name, dbMock) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, `../Src/Controllers/${name}.js`);
  delete require.cache[dbPath];
  delete require.cache[controllerPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: dbMock };
  return require(controllerPath);
}

test('normalizePhone accepts local and +251 formats and rejects junk', () => {
  const { normalizePhone } = require('../Src/Utils/validate.js');
  assert.equal(normalizePhone('0912345678'), '0912345678');
  assert.equal(normalizePhone('+251912345678'), '0912345678');
  assert.equal(normalizePhone('+251 912 345 678'), '0912345678');
  assert.equal(normalizePhone('251912345678'), '0912345678');
  assert.equal(normalizePhone('+251712345678'), '0712345678');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone(''), null);
  assert.equal(normalizePhone(null), null);
  assert.equal(normalizePhone('+25191234'), null);
});

test('getCustomer lists active rows by default and can include archived rows', async () => {
  const calls = [];
  const { getCustomer } = loadController('customerControllers', {
    query: async (sql) => {
      calls.push(sql);
      return [[]];
    },
  });

  await getCustomer({ query: {} }, makeRes());
  await getCustomer({ query: { includeArchived: 'true' } }, makeRes());

  assert.match(calls[0], /isActive\s*=\s*1/i);
  assert.doesNotMatch(calls[1], /isActive\s*=\s*1/i);
});

test('createCustomer ignores a client id, normalizes the phone, and returns the new id', async () => {
  const calls = [];
  const { createCustomer } = loadController('customerControllers', {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [{ insertId: 12 }];
    },
  });

  const res = makeRes();
  await createCustomer(
    {
      body: {
        customerId: 999,
        customerName: '  Abebe Kebede ',
        customerPhoneNumber: '+251 912 345 678',
      },
    },
    res
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.customerId, 12);
  assert.equal(calls.length, 1);
  assert.match(
    calls[0].sql,
    /INSERT INTO customer\s*\(\s*customerName\s*,\s*customerPhoneNumber\s*,\s*customerTin\s*,\s*customerCompany\s*\)/i
  );
  assert.deepEqual(calls[0].params, ['Abebe Kebede', '0912345678', '', '']);
  assert.ok(!String(res.body.message).includes('result.insertId'));
});

test('createCustomer rejects missing names and invalid phones before querying', async () => {
  let queries = 0;
  const { createCustomer } = loadController('customerControllers', {
    query: async () => {
      queries += 1;
      return [{ insertId: 1 }];
    },
  });

  for (const body of [
    { customerName: '', customerPhoneNumber: '0912345678' },
    { customerName: 'Abebe', customerPhoneNumber: '123' },
    { customerName: 'x'.repeat(121), customerPhoneNumber: '0912345678' },
  ]) {
    const res = makeRes();
    await createCustomer({ body }, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(queries, 0);
});

test('customer create and update persist optional TIN and company represented', async () => {
  const calls = [];
  const { createCustomer, updateCustomer } = loadController('customerControllers', {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return /INSERT/i.test(sql) ? [{ insertId: 5 }] : [{ affectedRows: 1 }];
    },
  });

  const created = makeRes();
  await createCustomer(
    {
      body: {
        customerName: 'Dawit',
        customerPhoneNumber: '0912345678',
        customerTin: '  0012345678 ',
        customerCompany: '  Bole Trading PLC ',
      },
    },
    created
  );
  assert.equal(created.statusCode, 201);
  assert.deepEqual(calls[0].params, ['Dawit', '0912345678', '0012345678', 'Bole Trading PLC']);

  const updated = makeRes();
  await updateCustomer(
    {
      params: { id: '5' },
      body: {
        customerName: 'Dawit',
        customerPhoneNumber: '0912345678',
        customerTin: '999',
        customerCompany: 'New Co',
      },
    },
    updated
  );
  assert.equal(updated.statusCode, 200);
  assert.match(calls[1].sql, /customerTin\s*=\s*\?/i);
  assert.match(calls[1].sql, /customerCompany\s*=\s*\?/i);
  assert.deepEqual(calls[1].params, ['Dawit', '0912345678', '999', 'New Co', '5']);
});

test('customer create rejects non-string or over-long TIN and company fields', async () => {
  let queries = 0;
  const { createCustomer, updateCustomer } = loadController('customerControllers', {
    query: async () => {
      queries += 1;
      return [{ insertId: 1 }];
    },
  });

  for (const extra of [
    { customerTin: 123 },
    { customerTin: 'x'.repeat(65) },
    { customerCompany: 42 },
    { customerCompany: 'x'.repeat(121) },
  ]) {
    const body = { customerName: 'Dawit', customerPhoneNumber: '0912345678', ...extra };
    const res = makeRes();
    await createCustomer({ body }, res);
    assert.equal(res.statusCode, 400, JSON.stringify(extra));

    const update = makeRes();
    await updateCustomer({ params: { id: '5' }, body }, update);
    assert.equal(update.statusCode, 400, JSON.stringify(extra));
  }
  assert.equal(queries, 0);
});

test('supplier create and update persist optional TIN and company represented', async () => {
  const calls = [];
  const { createSupplier, updateSupplier } = loadController('supplierControllers', {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return /INSERT/i.test(sql) ? [{ insertId: 6 }] : [{ affectedRows: 1 }];
    },
  });

  const created = makeRes();
  await createSupplier(
    {
      body: {
        supplierName: 'Bole Wholesale',
        supplierPhoneNumber: '0712345678',
        supplierTin: '  T-123 ',
        supplierCompany: '  Bole Group ',
      },
    },
    created
  );
  assert.equal(created.statusCode, 201);
  assert.match(calls[0].sql, /supplierTin/i);
  assert.match(calls[0].sql, /supplierCompany/i);
  assert.deepEqual(calls[0].params, ['Bole Wholesale', '0712345678', 'T-123', 'Bole Group']);

  const updated = makeRes();
  await updateSupplier(
    {
      params: { id: '6' },
      body: {
        supplierName: 'Bole Wholesale',
        supplierPhoneNumber: '0712345678',
        supplierTin: 'T-456',
        supplierCompany: 'Other Co',
      },
    },
    updated
  );
  assert.equal(updated.statusCode, 200);
  assert.deepEqual(calls[1].params, ['Bole Wholesale', '0712345678', 'T-456', 'Other Co', '6']);

  for (const extra of [
    { supplierTin: 7 },
    { supplierTin: 'x'.repeat(65) },
    { supplierCompany: 'x'.repeat(121) },
  ]) {
    const body = { supplierName: 'Bole', supplierPhoneNumber: '0712345678', ...extra };
    const res = makeRes();
    await createSupplier({ body }, res);
    assert.equal(res.statusCode, 400, JSON.stringify(extra));
  }
});

test('updateCustomer validates input and reports the right missing-entity message', async () => {
  const calls = [];
  const { updateCustomer } = loadController('customerControllers', {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [{ affectedRows: 0 }];
    },
  });

  const bad = makeRes();
  await updateCustomer(
    { params: { id: '3' }, body: { customerName: 'Abebe', customerPhoneNumber: 'nope' } },
    bad
  );
  assert.equal(bad.statusCode, 400);
  assert.equal(calls.length, 0);

  const missing = makeRes();
  await updateCustomer(
    { params: { id: '3' }, body: { customerName: 'Abebe', customerPhoneNumber: '+251912345678' } },
    missing
  );
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.body.message, 'Customer not found');
  assert.match(calls[0].sql, /AND isActive = 1/i);
  assert.deepEqual(calls[0].params, ['Abebe', '0912345678', '', '', '3']);
});

test('deleteCustomer archives instead of deleting and restoreCustomer reactivates', async () => {
  const calls = [];
  const { deleteCustomer, restoreCustomer } = loadController('customerControllers', {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
  });

  const archived = makeRes();
  await deleteCustomer({ params: { id: '4' } }, archived);
  assert.equal(archived.statusCode, 200);
  assert.match(calls[0].sql, /UPDATE customer SET isActive = 0/i);
  assert.doesNotMatch(calls[0].sql, /DELETE FROM/i);

  const restored = makeRes();
  await restoreCustomer({ params: { id: '4' } }, restored);
  assert.equal(restored.statusCode, 200);
  assert.match(calls[1].sql, /UPDATE customer SET isActive = 1/i);
});

test('supplier create normalizes the phone and uses the server id', async () => {
  const calls = [];
  const { createSupplier } = loadController('supplierControllers', {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [{ insertId: 21 }];
    },
  });

  const res = makeRes();
  await createSupplier(
    { body: { supplierName: ' Bole Wholesale ', supplierPhoneNumber: '+251712345678' } },
    res
  );

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.supplierId, 21);
  assert.deepEqual(calls[0].params, ['Bole Wholesale', '0712345678', '', '']);
});

test('supplier update validates input and archives via UPDATE', async () => {
  const calls = [];
  const { updateSupplier, deleteSupplier, restoreSupplier, getAllSuppliers } = loadController(
    'supplierControllers',
    {
      query: async (sql, params) => {
        calls.push({ sql, params });
        return [{ affectedRows: 1 }];
      },
    }
  );

  const bad = makeRes();
  await updateSupplier(
    { params: { id: '2' }, body: { supplierName: '', supplierPhoneNumber: '0912345678' } },
    bad
  );
  assert.equal(bad.statusCode, 400);
  assert.equal(calls.length, 0);

  const ok = makeRes();
  await updateSupplier(
    { params: { id: '2' }, body: { supplierName: 'Bole', supplierPhoneNumber: '+251912345678' } },
    ok
  );
  assert.equal(ok.statusCode, 200);
  assert.match(calls[0].sql, /AND isActive = 1/i);
  assert.deepEqual(calls[0].params, ['Bole', '0912345678', '', '', '2']);

  const archived = makeRes();
  await deleteSupplier({ params: { id: '2' } }, archived);
  assert.match(calls[1].sql, /UPDATE supplier SET isActive = 0/i);

  const restored = makeRes();
  await restoreSupplier({ params: { id: '2' } }, restored);
  assert.match(calls[2].sql, /UPDATE supplier SET isActive = 1/i);

  await getAllSuppliers({ query: {} }, makeRes());
  assert.match(calls[3].sql, /isActive\s*=\s*1/i);
});
