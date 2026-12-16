import assert from "node:assert/strict";
import test from "node:test";
import { matchesSearch, normalizeSearchValue } from "./search.js";

test("normalizeSearchValue handles null, numbers, and casing", () => {
  assert.equal(normalizeSearchValue(null), "");
  assert.equal(normalizeSearchValue(undefined), "");
  assert.equal(normalizeSearchValue(1500.5), "1500.5");
  assert.equal(normalizeSearchValue("  Abebe  "), "abebe");
});

test("matchesSearch returns true for an empty query", () => {
  assert.equal(matchesSearch("", ["anything"]), true);
  assert.equal(matchesSearch("   ", ["anything"]), true);
});

test("matchesSearch matches names case-insensitively", () => {
  assert.equal(matchesSearch("ABEBE", ["Abebe Kebede"]), true);
  assert.equal(matchesSearch("kebede", ["Abebe Kebede"]), true);
  assert.equal(matchesSearch("maria", ["Abebe Kebede"]), false);
});

test("matchesSearch requires every token to match somewhere", () => {
  const sale = ["12", "2026-12-16", "Abebe Kebede", 1500.5, "credit"];
  assert.equal(matchesSearch("abebe 1500", sale), true);
  assert.equal(matchesSearch("abebe cash", sale), false);
});

test("matchesSearch matches partial prices and IDs", () => {
  assert.equal(matchesSearch("500", [1500.5]), true);
  assert.equal(matchesSearch("500.5", [1500.5]), true);
  assert.equal(matchesSearch("12", [12]), true);
  assert.equal(matchesSearch("99", [12]), false);
});

test("matchesSearch searches products by type and description", () => {
  const product = ["Blue shirt", "Clothing", "blue", "Cotton shirt", 250, 400];
  assert.equal(matchesSearch("clothing", product), true);
  assert.equal(matchesSearch("cotton blue", product), true);
  assert.equal(matchesSearch("400", product), true);
});

test("matchesSearch ignores empty values", () => {
  assert.equal(matchesSearch("walk-in", [null, undefined, "", "Walk-in"]), true);
});
