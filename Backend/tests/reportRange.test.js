const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';

const { createReportController } = require('../Src/Controllers/reportControllers.js');

function fakeRes() {
  return {
    statusCode: 0,
    payload: undefined,
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.payload = body;
      return this;
    },
  };
}

test('data range returns the earliest transaction date', async () => {
  const controller = createReportController({
    query: async () => [[{ earliestDate: '2026-12-16' }]],
  });
  const res = fakeRes();

  await controller.getDataRange({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.earliestDate, '2026-12-16');
});

test('data range returns null when the shop has no transactions yet', async () => {
  const controller = createReportController({
    query: async () => [[{ earliestDate: null }]],
  });
  const res = fakeRes();

  await controller.getDataRange({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.earliestDate, null);
});
