// Unit-aware quantity rules: carton and piece are whole numbers, meter allows
// up to three decimals. Quantities are handled as integer thousandths so line
// totals never drift through floating point.
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  UNIT_CODES,
  UNIT_NAMES,
  MAX_QUANTITY_MILLI,
  isUnit,
  toQuantityMilli,
  quantityMilliToAmount,
  quantityMilliToNumber,
  lineTotalCents,
} = require('../Src/Utils/units.js');
const { MAX_AMOUNT_CENTS } = require('../Src/Utils/money.js');

test('unit codes map to their full names', () => {
  assert.deepEqual(UNIT_CODES, ['ctn', 'pec', 'mt']);
  assert.deepEqual(UNIT_NAMES, { ctn: 'carton', pec: 'piece', mt: 'meter' });
  for (const code of UNIT_CODES) {
    assert.equal(isUnit(code), true);
  }
  for (const bad of ['', 'CTN', 'kg', null, undefined, 0]) {
    assert.equal(isUnit(bad), false);
  }
});

test('carton and piece quantities are whole numbers', () => {
  assert.equal(toQuantityMilli('2', 'ctn'), 2000);
  assert.equal(toQuantityMilli(2, 'pec'), 2000);
  assert.equal(toQuantityMilli('0', 'pec', { allowZero: true }), 0);
  for (const bad of ['2.5', '0.001', 2.5, '1e3', '.5', '1.', '-1', -1]) {
    assert.equal(toQuantityMilli(bad, 'pec'), null, `${bad} must be rejected for piece`);
  }
});

test('meter quantities accept up to three decimals', () => {
  assert.equal(toQuantityMilli('2.5', 'mt'), 2500);
  assert.equal(toQuantityMilli('2.123', 'mt'), 2123);
  assert.equal(toQuantityMilli(0.001, 'mt'), 1);
  assert.equal(toQuantityMilli('0002.500', 'mt'), 2500);
  for (const bad of ['2.1234', 2.1234, 1.0005, '1e3', '.5', '1.', '-0.5', -0.5]) {
    assert.equal(toQuantityMilli(bad, 'mt'), null, `${bad} must be rejected for meter`);
  }
});

test('quantity parsing rejects missing, malformed, and out-of-range values', () => {
  for (const bad of [null, undefined, '', '   ', 'abc', NaN, Infinity]) {
    assert.equal(toQuantityMilli(bad, 'mt'), null);
  }
  assert.equal(toQuantityMilli('0', 'mt'), null, 'line quantities are positive');
  assert.equal(toQuantityMilli('0', 'mt', { allowZero: true }), 0);
  assert.equal(toQuantityMilli('999999999.999', 'mt'), MAX_QUANTITY_MILLI);
  assert.equal(toQuantityMilli('1000000000', 'mt'), null);
  assert.equal(toQuantityMilli('1000000000', 'pec'), null);
  assert.equal(toQuantityMilli('1', 'kg'), null, 'unknown units are rejected');
});

test('integer thousandths format as database-ready quantities', () => {
  assert.equal(quantityMilliToAmount(2500), '2.5');
  assert.equal(quantityMilliToAmount(2123), '2.123');
  assert.equal(quantityMilliToAmount(1000), '1');
  assert.equal(quantityMilliToAmount(0), '0');
  assert.equal(quantityMilliToNumber(2500), 2.5);
  assert.equal(quantityMilliToNumber(2123), 2.123);
});

test('line totals round half-up to whole cents per line', () => {
  assert.equal(lineTotalCents(100, 2500), 250);
  assert.equal(lineTotalCents(1, 500), 1);
  assert.equal(lineTotalCents(1, 499), 0);
  assert.equal(lineTotalCents(1, 1500), 2);
  assert.equal(lineTotalCents(0, 1000), 0);
});

test('line totals reject invalid inputs and amounts above the money ceiling', () => {
  for (const [price, quantity] of [
    [-1, 1000],
    [1.5, 1000],
    [null, 1000],
    [100, 0],
    [100, -1],
    [100, 1.5],
    [MAX_AMOUNT_CENTS + 1, 1000],
    [MAX_AMOUNT_CENTS, 1500],
  ]) {
    assert.equal(lineTotalCents(price, quantity), null, `${price} x ${quantity} must be rejected`);
  }
  assert.equal(lineTotalCents(MAX_AMOUNT_CENTS, 1000), MAX_AMOUNT_CENTS);
});
