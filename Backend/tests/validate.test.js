const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeRequestId } = require('../Src/Utils/validate.js');

test('normalizeRequestId trims and bounds idempotency keys to 64 characters', () => {
  assert.equal(normalizeRequestId('  req-1  '), 'req-1');
  assert.equal(normalizeRequestId('x'.repeat(64)), 'x'.repeat(64));
  assert.equal(normalizeRequestId('x'.repeat(65)), null);
  assert.equal(normalizeRequestId(''), null);
  assert.equal(normalizeRequestId('   '), null);
  assert.equal(normalizeRequestId(null), null);
  assert.equal(normalizeRequestId(123), null);
});
