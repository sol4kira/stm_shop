import assert from "node:assert/strict";
import test from "node:test";
import { formatDebtLimitForInput, parseDebtLimit } from "./settings.js";

test("parseDebtLimit accepts non-negative amounts with up to two decimals", () => {
  assert.equal(parseDebtLimit("50000"), 50000);
  assert.equal(parseDebtLimit(" 50000.50 "), 50000.5);
  assert.equal(parseDebtLimit("0"), 0);
  assert.equal(parseDebtLimit(60000), 60000);
  assert.equal(parseDebtLimit("0.01"), 0.01);
  assert.equal(parseDebtLimit("99999999.99"), 99999999.99);
});

test("parseDebtLimit rejects missing, negative, malformed, and sub-cent values", () => {
  for (const value of [
    "",
    "   ",
    null,
    undefined,
    "-1",
    -1,
    "abc",
    "50000.123",
    "50000.1.2",
    "1e3",
    "100000000",
    NaN,
    Infinity,
  ]) {
    assert.equal(parseDebtLimit(value), null, String(value));
  }
});

test("formatDebtLimitForInput renders a plain numeric string or empty", () => {
  assert.equal(formatDebtLimitForInput(50000), "50000");
  assert.equal(formatDebtLimitForInput("50000.00"), "50000");
  assert.equal(formatDebtLimitForInput(60000.5), "60000.5");
  assert.equal(formatDebtLimitForInput(""), "");
  assert.equal(formatDebtLimitForInput(null), "");
  assert.equal(formatDebtLimitForInput("abc"), "");
});
