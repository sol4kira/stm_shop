import assert from "node:assert/strict";
import test from "node:test";
import { buildCsv, escapeCsvCell, sanitizeSpreadsheetValue } from "./csv.js";

test("sanitizeSpreadsheetValue prefixes formula-like strings with an apostrophe", () => {
  assert.equal(sanitizeSpreadsheetValue("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetValue("+1234"), "'+1234");
  assert.equal(sanitizeSpreadsheetValue("-2+3"), "'-2+3");
  assert.equal(sanitizeSpreadsheetValue("@cmd"), "'@cmd");
  assert.equal(sanitizeSpreadsheetValue("\t=1+1"), "'\t=1+1");
  assert.equal(sanitizeSpreadsheetValue("\r=1+1"), "'\r=1+1");
  assert.equal(sanitizeSpreadsheetValue("\n=1+1"), "'\n=1+1");
});

test("sanitizeSpreadsheetValue leaves normal text and numbers untouched", () => {
  assert.equal(sanitizeSpreadsheetValue("Abebe Kebede"), "Abebe Kebede");
  assert.equal(sanitizeSpreadsheetValue("1500.50"), "1500.50");
  assert.equal(sanitizeSpreadsheetValue(-25), -25);
  assert.equal(sanitizeSpreadsheetValue(0), 0);
  assert.equal(sanitizeSpreadsheetValue(null), "");
  assert.equal(sanitizeSpreadsheetValue(undefined), "");
});

test("escapeCsvCell quotes cells with commas, quotes, or newlines", () => {
  assert.equal(escapeCsvCell("plain"), "plain");
  assert.equal(escapeCsvCell("a,b"), '"a,b"');
  assert.equal(escapeCsvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(escapeCsvCell("line1\nline2"), '"line1\nline2"');
});

test("escapeCsvCell sanitizes formulas before quoting", () => {
  assert.equal(escapeCsvCell('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
  assert.equal(escapeCsvCell(-25), "-25");
});

test("buildCsv renders header labels and rows using values or accessors", () => {
  const columns = [
    { label: "Customer name", value: "customerName" },
    { label: "Total amount", value: (row) => row.saleTotalAmount },
  ];
  const csv = buildCsv(columns, [
    { customerName: "=Evil", saleTotalAmount: 10.5 },
    { customerName: "Abebe, Kebede", saleTotalAmount: 20 },
  ]);
  assert.equal(
    csv,
    [
      "Customer name,Total amount",
      "'=Evil,10.5",
      '"Abebe, Kebede",20',
    ].join("\n")
  );
});

test("buildCsv handles empty row lists", () => {
  assert.equal(buildCsv([{ label: "A", value: "a" }], []), "A");
});
