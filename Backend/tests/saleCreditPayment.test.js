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

function loadController({ connection, pool }) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const controllerPath = path.resolve(__dirname, '../Src/Controllers/saleCreditControllers.js');
  delete require.cache[dbPath];
  delete require.cache[controllerPath];

  const dbMock = pool || {
    query: async () => {
      throw new Error('pool.query should not be used for credit payment');
    },
    getConnection: async () => connection,
  };

  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: dbMock,
  };

  return require(controllerPath);
}

test('createSaleCreditPayment applies payment atomically with requestId idempotency (AC-01/AC-02)', async () => {
  const calls = [];
  const connection = {
    beginTransaction: async () => calls.push('begin'),
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM sale_credit') && sql.includes('FOR UPDATE')) {
        return [[{ saleCreditAmount: 500 }]];
      }
      if (sql.includes('FROM sale_credit_payment') && sql.includes('requestId')) {
        return [[]];
      }
      if (sql.startsWith('INSERT INTO sale_credit_payment')) {
        return [{ insertId: 77 }];
      }
      if (sql.startsWith('UPDATE sale_credit SET')) {
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
  };

  const { createSaleCreditPayment } = loadController({ connection });
  const req = {
    params: { creditId: '10' },
    body: { saleCreditPaymentAmount: 200, requestId: 'pay-req-1' },
  };
  const res = makeRes();

  await createSaleCreditPayment(req, res);

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, {
    message: 'Payment recorded successfully',
    remainingAmount: 300,
    paymentId: 77,
    requestId: 'pay-req-1',
    idempotent: false,
  });

  assert.deepEqual(calls[0], 'begin');
  assert.ok(calls.some((c) => c.sql && c.sql.includes('FROM sale_credit') && c.sql.includes('FOR UPDATE')));
  assert.ok(calls.some((c) => c.sql && c.sql.startsWith('INSERT INTO sale_credit_payment') && JSON.stringify(c.params).includes('pay-req-1')));
  assert.ok(calls.some((c) => c.sql && c.sql.startsWith('UPDATE sale_credit SET saleCreditAmount = ? WHERE saleCreditId = ?')));
  assert.ok(calls.includes('commit'));
  assert.ok(calls.includes('release'));
  assert.ok(!calls.includes('rollback'));
});

test('createSaleCreditPayment is idempotent for same requestId and does not double-apply (AC-02)', async () => {
  const calls = [];
  const connection = {
    beginTransaction: async () => calls.push('begin'),
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM sale_credit') && sql.includes('FOR UPDATE')) {
        return [[{ saleCreditAmount: 300 }]];
      }
      if (sql.includes('FROM sale_credit_payment') && sql.includes('requestId')) {
        return [[{ saleCreditPaymentId: 77, saleCreditPaymentAmount: 200, requestId: 'pay-req-1' }]];
      }
      if (sql.startsWith('INSERT INTO sale_credit_payment') || sql.startsWith('UPDATE sale_credit SET')) {
        throw new Error('should not write when requestId already applied');
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
  };

  const { createSaleCreditPayment } = loadController({ connection });
  const req = {
    params: { creditId: '10' },
    body: { saleCreditPaymentAmount: 200, requestId: 'pay-req-1' },
  };
  const res = makeRes();

  await createSaleCreditPayment(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.idempotent, true);
  assert.equal(res.body.paymentId, 77);
  assert.equal(res.body.remainingAmount, 300);
  assert.ok(calls.includes('commit'));
  assert.ok(!calls.includes('rollback'));
  assert.ok(!calls.some((c) => c.sql && c.sql.startsWith('INSERT INTO sale_credit_payment')));
  assert.ok(!calls.some((c) => c.sql && c.sql.startsWith('UPDATE sale_credit SET')));
});

test('createSaleCreditPayment rejects overpayment and rolls back (AC-01)', async () => {
  const calls = [];
  const connection = {
    beginTransaction: async () => calls.push('begin'),
    query: async (sql) => {
      calls.push({ sql });
      if (sql.includes('FROM sale_credit') && sql.includes('FOR UPDATE')) {
        return [[{ saleCreditAmount: 100 }]];
      }
      if (sql.includes('FROM sale_credit_payment') && sql.includes('requestId')) {
        return [[]];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
  };

  const { createSaleCreditPayment } = loadController({ connection });
  const req = {
    params: { creditId: '10' },
    body: { saleCreditPaymentAmount: 200, requestId: 'pay-req-2' },
  };
  const res = makeRes();

  await createSaleCreditPayment(req, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /exceeds|over/i);
  assert.ok(calls.includes('rollback'));
  assert.ok(!calls.includes('commit'));
  assert.ok(calls.includes('release'));
  assert.ok(!calls.some((c) => c.sql && c.sql.startsWith('INSERT INTO sale_credit_payment')));
});

test('createSaleCreditPayment rejects loosely typed and sub-cent amounts', async () => {
  const connection = {
    beginTransaction: async () => { throw new Error('must not start transaction'); },
    query: async () => { throw new Error('must not query'); },
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };

  const { createSaleCreditPayment } = loadController({ connection });
  for (const saleCreditPaymentAmount of [true, '1.005', 1.005, '1e2', '0x10']) {
    const req = {
      params: { creditId: '10' },
      body: { saleCreditPaymentAmount, requestId: 'bad-amount' },
    };
    const res = makeRes();
    await createSaleCreditPayment(req, res);
    assert.equal(res.statusCode, 400, `amount ${String(saleCreditPaymentAmount)} must be rejected`);
  }
});

test('createSaleCreditPayment rejects missing or oversized requestId', async () => {
  const connection = {
    beginTransaction: async () => { throw new Error('must not start transaction'); },
    query: async () => { throw new Error('must not query'); },
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };

  const { createSaleCreditPayment } = loadController({ connection });
  for (const requestId of ['', '   ', 'x'.repeat(65), 42]) {
    const req = {
      params: { creditId: '10' },
      body: { saleCreditPaymentAmount: 200, requestId },
    };
    const res = makeRes();
    await createSaleCreditPayment(req, res);
    assert.equal(res.statusCode, 400, `requestId ${String(requestId)} must be rejected`);
  }
});

test('createSaleCreditPayment subtracts cents without float drift', async () => {
  const calls = [];
  const connection = {
    beginTransaction: async () => {},
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM sale_credit') && sql.includes('FOR UPDATE')) {
        return [[{ saleCreditAmount: '0.30' }]];
      }
      if (sql.includes('FROM sale_credit_payment') && sql.includes('requestId')) {
        return [[]];
      }
      if (sql.startsWith('INSERT INTO sale_credit_payment')) return [{ insertId: 88 }];
      if (sql.startsWith('UPDATE sale_credit SET')) return [{ affectedRows: 1 }];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };

  const { createSaleCreditPayment } = loadController({ connection });
  const req = {
    params: { creditId: '10' },
    body: { saleCreditPaymentAmount: '0.10', requestId: 'cents-req' },
  };
  const res = makeRes();

  await createSaleCreditPayment(req, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.remainingAmount, 0.2);
  const insert = calls.find((c) => c.sql && c.sql.startsWith('INSERT INTO sale_credit_payment'));
  assert.deepEqual(insert.params, ['0.10', '10', 'cents-req']);
  const update = calls.find((c) => c.sql && c.sql.startsWith('UPDATE sale_credit SET'));
  assert.deepEqual(update.params, ['0.20', '10']);
});
