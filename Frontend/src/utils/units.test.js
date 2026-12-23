import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_UNIT,
  UNIT_CODES,
  UNIT_NAMES,
  UNIT_OPTIONS,
  describeQuantityWithUnit,
  formatLineSubtotal,
  formatQuantitiesByUnit,
  formatQuantityWithUnit,
  isUnit,
  isValidQuantityForUnit,
  lineTotalCents,
  quantityStep,
  quantityToMilli,
  quantityValidationMessage,
  summarizeQuantitiesByUnit,
  unitAbbreviation,
  unitDescription,
  unitName,
} from "./units.js";

test("defines the three fixed product units with full names", () => {
  assert.deepEqual([...UNIT_CODES], ["ctn", "pec", "mt"]);
  assert.equal(DEFAULT_UNIT, "pec");
  assert.equal(UNIT_NAMES.ctn, "carton");
  assert.equal(unitName("pec"), "pcs");
  assert.equal(unitName("mt"), "meter");
  assert.equal(unitName("kg"), "");
  assert.equal(unitAbbreviation("ctn"), "ctn");
  assert.equal(unitAbbreviation("pec"), "pcs");
  assert.equal(unitAbbreviation("mt"), "mt");
  assert.equal(unitAbbreviation("kg"), "");
  assert.equal(unitDescription("ctn"), "carton");
  assert.equal(unitDescription("pec"), "piece");
  assert.equal(unitDescription("mt"), "meter");
  assert.equal(unitDescription("kg"), "");
  assert.equal(isUnit("ctn"), true);
  assert.equal(isUnit("kg"), false);
  assert.deepEqual(
    UNIT_OPTIONS.map((option) => [option.label, option.title]),
    [
      ["ctn", "carton"],
      ["pcs", "piece"],
      ["mt", "meter"],
    ]
  );
  assert.ok(
    UNIT_OPTIONS.every((option) => !option.label.includes("pec")),
    "unit dropdown labels must never expose the storage code pec"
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
  assert.equal(formatQuantityWithUnit("200", "pec"), "200 pcs");
  assert.equal(formatQuantityWithUnit("2.5", "mt"), "2.5 mt");
  assert.equal(formatQuantityWithUnit(5, undefined), "5");
  assert.equal(describeQuantityWithUnit("200", "pec"), "200 pcs");
  assert.equal(describeQuantityWithUnit("2.5", "mt"), "2.5 meter");
});

test("quantityToMilli converts valid quantities and rejects the rest", () => {
  assert.equal(quantityToMilli("200", "pec"), 200000);
  assert.equal(quantityToMilli("2.5", "mt"), 2500);
  assert.equal(quantityToMilli("2.125", "mt"), 2125);
  assert.equal(quantityToMilli(2, "ctn"), 2000);
  assert.equal(quantityToMilli("2.5", "pec"), null);
  assert.equal(quantityToMilli("2.000", "ctn"), null);
  assert.equal(quantityToMilli("", "pec"), null);
  assert.equal(quantityToMilli("10", "kg"), null);
});

test("lineTotalCents rounds each unit-aware line once, half up", () => {
  assert.equal(lineTotalCents(1001, 2500), 2503);
  assert.equal(lineTotalCents(1010, 3000), 3030);
  assert.equal(lineTotalCents(100, 333), 33);
  assert.equal(lineTotalCents(100, 0), null);
  assert.equal(lineTotalCents(null, 1000), null);
});

test("summarizeQuantitiesByUnit totals thousandths per unit in unit order", () => {
  const lines = [
    { quantity: "0.1", unit: "mt" },
    { quantity: "2", unit: "ctn" },
    { quantity: "0.2", unit: "mt" },
    { quantity: "3", unit: "pec" },
    { quantity: "1", unit: "kg" },
    { quantity: "1.5", unit: "pec" },
  ];
  assert.deepEqual(summarizeQuantitiesByUnit(lines), [
    { unit: "ctn", quantity: 2 },
    { unit: "pec", quantity: 3 },
    { unit: "mt", quantity: 0.3 },
  ]);
  assert.deepEqual(summarizeQuantitiesByUnit([]), []);
  assert.deepEqual(summarizeQuantitiesByUnit(null), []);
  assert.deepEqual(
    summarizeQuantitiesByUnit([
      { quantity: "2.000", unit: "ctn" },
      { quantity: "3.000", unit: "pec" },
    ]),
    [
      { unit: "ctn", quantity: 2 },
      { unit: "pec", quantity: 3 },
    ]
  );
});

test("formatQuantitiesByUnit renders one labeled total per unit or a dash", () => {
  assert.equal(
    formatQuantitiesByUnit([
      { quantity: "2", unit: "ctn" },
      { quantity: "1.5", unit: "mt" },
      { quantity: "0.25", unit: "mt" },
    ]),
    "2 ctn, 1.75 mt"
  );
  assert.equal(
    formatQuantitiesByUnit([
      { quantity: "2.000", unit: "ctn" },
      { quantity: "3.500", unit: "mt" },
    ]),
    "2 ctn, 3.5 mt"
  );
  assert.equal(formatQuantitiesByUnit([{ quantity: "bad", unit: "mt" }]), "—");
  assert.equal(formatQuantitiesByUnit([]), "—");
});

test("formatLineSubtotal uses half-up cent rounding per line", () => {
  assert.equal(formatLineSubtotal("10.01", "2.5", "mt"), "25.03 ETB");
  assert.equal(formatLineSubtotal("10.10", "3", "pec"), "30.30 ETB");
  assert.equal(formatLineSubtotal("2250.00", "2.000", "ctn"), "4,500.00 ETB");
  assert.equal(formatLineSubtotal("", "3", "pec"), "—");
  assert.equal(formatLineSubtotal("10", "2.5", "pec"), "—");
  assert.equal(formatLineSubtotal("10", "0", "mt"), "0.00 ETB");
});
