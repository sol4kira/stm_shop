import assert from "node:assert/strict";
import test from "node:test";
import {
  OWNER_ONLY_PATHS,
  canManageProducts,
  canRecordCreditPayments,
  getNavGroups,
  isPathAllowed,
} from "./navigation.js";

function destinations(groups) {
  return groups.flatMap((group) => [
    ...group.items.map((item) => item.to),
    ...(group.creditItems || []).map((item) => item.to),
  ]);
}

test("owner navigation keeps every existing destination plus Settings", () => {
  const groups = getNavGroups("owner");
  assert.deepEqual(destinations(groups), [
    "/Dashboard",
    "/Products",
    "/Purchases",
    "/Sales",
    "/Customers",
    "/Suppliers",
    "/credits/customer",
    "/credits/supplier",
    "/Report",
    "/Settings",
  ]);
  const credits = groups.find((group) => group.hasCredits);
  assert.deepEqual(
    credits.creditItems.map((item) => item.to),
    ["/credits/customer", "/credits/supplier"]
  );
});

test("sales navigation only exposes permitted pages and customer credits", () => {
  const groups = getNavGroups("sales");
  assert.deepEqual(destinations(groups), [
    "/Dashboard",
    "/Products",
    "/Sales",
    "/Customers",
    "/credits/customer",
  ]);
  const credits = groups.find((group) => group.hasCredits);
  assert.deepEqual(
    credits.creditItems.map((item) => item.to),
    ["/credits/customer"]
  );
  assert.equal(
    groups.some((group) => group.id === "insights"),
    false
  );
});

test("isPathAllowed blocks owner-only pages for sales and allows owner everywhere", () => {
  for (const path of [
    "/Report",
    "/Suppliers",
    "/Purchases",
    "/Settings",
    "/credits/supplier",
    "/credits/supplier/anything",
  ]) {
    assert.equal(isPathAllowed("sales", path), false, path);
    assert.equal(isPathAllowed("owner", path), true, path);
  }

  for (const path of ["/Dashboard", "/Products", "/Sales", "/Customers", "/credits/customer"]) {
    assert.equal(isPathAllowed("sales", path), true, path);
  }

  assert.ok(OWNER_ONLY_PATHS.includes("/Report"));
});

test("canManageProducts grants product editing to owners only", () => {
  assert.equal(canManageProducts("owner"), true);
  assert.equal(canManageProducts("sales"), false);
  assert.equal(canManageProducts(undefined), false);
});

test("canRecordCreditPayments grants credit payment recording to owners only", () => {
  assert.equal(canRecordCreditPayments("owner"), true);
  assert.equal(canRecordCreditPayments("sales"), false);
  assert.equal(canRecordCreditPayments(undefined), false);
});
