// Report endpoints: validated half-open date ranges, bounded pagination,
// deduplicated payment joins, and index-friendly "today" queries.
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

function loadController(name, query) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, `../Src/Controllers/${name}.js`);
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

test('sales and purchase report summaries reject missing or invalid date ranges', async () => {
  for (const [name, fn] of [
    ['salesControllers', 'getSalesSummary'],
    ['purchaseControllers', 'getPurchaseSummary'],
  ]) {
    let queries = 0;
    const controller = loadController(name, async () => {
      queries += 1;
      return [[{}]];
    });
    for (const query of [{}, { from: 'not-a-date', to: '2026-01-01' }, { from: '2026-01-01' }]) {
      const res = makeRes();
      await controller[fn]({ query }, res);
      assert.equal(res.statusCode, 400, `${name}.${fn} ${JSON.stringify(query)}`);
    }
    assert.equal(queries, 0, `${name}.${fn} must reject before querying`);
  }
});

test('report details use a half-open range, bounded limit, and dedupe payments', async () => {
  for (const [name, fn, dateColumn] of [
    ['salesControllers', 'getSalesDetails', 'saleDate'],
    ['purchaseControllers', 'getPurchaseDetails', 'purchaseDate'],
  ]) {
    const calls = [];
    const controller = loadController(name, async (sql, params) => {
      calls.push({ sql, params });
      if (/COUNT\(\*\)/i.test(sql)) return [[{ totalRows: 1 }]];
      return [[{ ok: 1 }]];
    });

    const res = makeRes();
    await controller[fn](
      {
        query: {
          from: '2025-09-11',
          endExclusive: '2026-09-11',
          page: 'abc',
          limit: '100000',
        },
      },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.currentPage, 1);
    const detailQuery = calls[0];
    assert.match(detailQuery.sql, new RegExp(`${dateColumn} >= \\? AND ${dateColumn} < \\?`));
    assert.deepEqual(detailQuery.params.slice(0, 2), ['2025-09-11', '2026-09-11']);
    assert.deepEqual(detailQuery.params.slice(-2), [500, 0]);
    assert.ok(!/LEFT JOIN\s+\w*_payment/i.test(detailQuery.sql), 'detail rows must not duplicate per payment');
    assert.ok(!/\bYEAR\(|DATE_FORMAT\(|DATE\(\s*saleDate/i.test(detailQuery.sql));
    if (name === 'salesControllers') {
      assert.match(detailQuery.sql, /AS salePaidAmount/);
      assert.match(detailQuery.sql, /AS saleCreditRemaining/);
    }
  }
});

test('sale and purchase lists avoid duplicate payment rows', async () => {
  for (const [name, fn] of [
    ['salesControllers', 'getAllSale'],
    ['purchaseControllers', 'getAllPurchase'],
  ]) {
    const calls = [];
    const controller = loadController(name, async (sql) => {
      calls.push(sql);
      return [[]];
    });
    await controller[fn]({}, makeRes());
    assert.ok(!/LEFT JOIN\s+\w*_payment/i.test(calls[0]), `${name}.${fn} must not join payment rows directly`);
    assert.match(calls[0], /FROM\s+\w*_payment/i, 'payment type should come from a scalar subquery');
  }
});

test('dashboard today totals use an index-friendly date range instead of DATE()', async () => {
  for (const [name, fn] of [
    ['salesControllers', 'getDashboardSalesTotal'],
    ['purchaseControllers', 'getDashboardPurchaseTotal'],
  ]) {
    const calls = [];
    const controller = loadController(name, async (sql) => {
      calls.push(sql);
      return [[{ total: 0 }]];
    });
    await controller[fn]({}, makeRes());
    assert.ok(!/DATE\(\s*(saleDate|purchaseDate)\s*\)/i.test(calls[0]), `${name}.${fn}`);
    assert.match(calls[0], />= CURDATE\(\)/i);
    assert.match(calls[0], /< DATE_ADD\(CURDATE\(\), INTERVAL 1 DAY\)/i);
  }
});
