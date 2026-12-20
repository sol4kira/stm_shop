import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_UNIT,
  UNIT_CODES,
  UNIT_NAMES,
  UNIT_OPTIONS,
  describeQuantityWithUnit,
  formatQuantityWithUnit,
  isUnit,
  isValidQuantityForUnit,
  quantityStep,
  quantityValidationMessage,
  unitName,
} from "./units.js";

test("defines the three fixed product units with full names", () => {
  assert.deepEqual([...UNIT_CODES], ["ctn", "pec", "mt"]);
  assert.equal(DEFAULT_UNIT, "pec");
  assert.equal(UNIT_NAMES.ctn, "carton");
  assert.equal(unitName("pec"), "piece");
  assert.equal(unitName("mt"), "meter");
  assert.equal(unitName("kg"), "");
  assert.equal(isUnit("ctn"), true);
  assert.equal(isUnit("kg"), false);
  assert.deepEqual(
    UNIT_OPTIONS.map((option) => option.label),
    ["Carton (ctn)", "Piece (pec)", "Meter (mt)"]
  );
});

test("meter accepts up to three decimals while carton and piece stay whole", () => {
  assert.equal(quantityStep("ctn"), "1");
  assert.equal(quantityStep("pec"), "1");
  assert.equal(quantityStep("mt"), "0.001");

  assert.equal(isValidQuantityForUnit("10", "pec"), true);
  assert.equal(isValidQuantityForUnit("0", "ctn"), true);
  assert.equal(isValidQuantityForUnit("2.5", "pec"), false);
  assert.equal(isValidQuantityForUnit("3.0", "ctn"), false);
  assert.equal(isValidQuantityForUnit("-1", "pec"), false);
  assert.equal(isValidQuantityForUnit("", "pec"), false);

  assert.equal(isValidQuantityForUnit("2.5", "mt"), true);
  assert.equal(isValidQuantityForUnit("2.125", "mt"), true);
  assert.equal(isValidQuantityForUnit("2.1234", "mt"), false);
  assert.equal(isValidQuantityForUnit("1.", "mt"), false);
  assert.equal(isValidQuantityForUnit(2.5, "mt"), true);
  assert.equal(isValidQuantityForUnit(2.1234, "mt"), false);
  assert.equal(isValidQuantityForUnit(2, "pec"), true);
  assert.equal(isValidQuantityForUnit(2.5, "pec"), false);
  assert.equal(isValidQuantityForUnit("10", "kg"), false);

  assert.equal(isValidQuantityForUnit("999999999.999", "mt"), true);
  assert.equal(isValidQuantityForUnit("1000000000", "pec"), false);
});

test("validation messages explain the decimal rule per unit", () => {
  assert.match(quantityValidationMessage("mt"), /3 decimals/);
  assert.match(quantityValidationMessage("pec"), /whole number/);
  assert.match(quantityValidationMessage("ctn"), /whole number/);
});

test("quantity display pairs the abbreviation with a full-name description", () => {
  assert.equal(formatQuantityWithUnit("200", "pec"), "200 pec");
  assert.equal(formatQuantityWithUnit("2.5", "mt"), "2.5 mt");
  assert.equal(formatQuantityWithUnit(5, undefined), "5");
  assert.equal(describeQuantityWithUnit("200", "pec"), "200 piece");
  assert.equal(describeQuantityWithUnit("2.5", "mt"), "2.5 meter");
});
