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

// Loads the real settings controller/util against an in-memory shop_setting row.
function loadSettings(dbState) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, '../Src/Controllers/settingsControllers.js');
  const utilPath = path.resolve(__dirname, '../Src/Utils/settings.js');
  delete require.cache[dbPath];
  delete require.cache[controllerPath];
  delete require.cache[utilPath];
  const calls = [];
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
      async query(sql, params) {
        calls.push({ sql, params });
        if (/FROM shop_setting/i.test(sql)) {
          const value = dbState.get('max_customer_debt');
          return [value === undefined ? [] : [{ settingValue: value }]];
        }
        if (/INSERT INTO shop_setting/i.test(sql)) {
          dbState.set(params[0], params[1]);
          return [{}];
        }
        return [[]];
      },
    },
  };
  return { controller: require(controllerPath), calls };
}

test('getSettings returns the configured customer debt limit as a number', async () => {
  const { controller } = loadSettings(new Map([['max_customer_debt', '50000.00']]));
  const res = makeRes();
  await controller.getSettings({}, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { maxCustomerDebt: 50000 });
});

test('getSettings falls back to 50000 for missing, invalid, or negative rows', async () => {
  for (const value of [undefined, 'abc', '-5']) {
    const state = new Map();
    if (value !== undefined) state.set('max_customer_debt', value);
    const { controller } = loadSettings(state);
    const res = makeRes();
    await controller.getSettings({}, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { maxCustomerDebt: 50000 });
  }
});

test('updateSettings rejects missing, negative, malformed, and over-precise limits', async () => {
  for (const body of [
    {},
    { maxCustomerDebt: null },
    { maxCustomerDebt: -1 },
    { maxCustomerDebt: 'abc' },
    { maxCustomerDebt: '50000.123' },
    { maxCustomerDebt: 100000000 },
  ]) {
    const state = new Map([['max_customer_debt', '50000.00']]);
    const { controller, calls } = loadSettings(state);
    const res = makeRes();
    await controller.updateSettings({ body }, res);
    assert.equal(res.statusCode, 400, JSON.stringify(body));
    assert.deepEqual(res.body, {
      message: 'A valid non-negative debt limit is required',
    });
    assert.ok(!calls.some((call) => /INSERT INTO shop_setting/i.test(call.sql)));
  }
});

test('updateSettings persists the value and returns it as a number', async () => {
  const state = new Map([['max_customer_debt', '50000.00']]);
  const { controller, calls } = loadSettings(state);

  const res = makeRes();
  await controller.updateSettings({ body: { maxCustomerDebt: '60000.50' } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { maxCustomerDebt: 60000.5 });
  assert.equal(state.get('max_customer_debt'), '60000.50');
  const write = calls.find((call) => /INSERT INTO shop_setting/i.test(call.sql));
  assert.ok(write);
  assert.match(write.sql, /ON DUPLICATE KEY UPDATE/i);
  assert.deepEqual(write.params, ['max_customer_debt', '60000.50']);

  const zero = makeRes();
  await controller.updateSettings({ body: { maxCustomerDebt: 0 } }, zero);
  assert.equal(zero.statusCode, 200);
  assert.deepEqual(zero.body, { maxCustomerDebt: 0 });
  assert.equal(state.get('max_customer_debt'), '0.00');
});
