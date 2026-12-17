import assert from "node:assert/strict";
import test from "node:test";
import { getSalePaymentStatus } from "./saleStatus.js";

test("cash and mobile money sales are Paid", () => {
  assert.equal(
    getSalePaymentStatus({
      salePaymentType: "cash",
      saleTotalAmount: "1500.00",
      salePaidAmount: "1500.00",
      saleCreditRemaining: null,
    }),
    "Paid"
  );
  assert.equal(
    getSalePaymentStatus({
      salePaymentType: "mobile_banking",
      saleTotalAmount: 320,
      salePaidAmount: 320,
      saleCreditRemaining: 0,
    }),
    "Paid"
  );
});

test("credit sales distinguish Unpaid, Partial, and fully settled", () => {
  assert.equal(
    getSalePaymentStatus({
      salePaymentType: "credit",
      saleTotalAmount: "1000.00",
      salePaidAmount: "0.00",
      saleCreditRemaining: "1000.00",
    }),
    "Unpaid"
  );
  assert.equal(
    getSalePaymentStatus({
      salePaymentType: "credit",
      saleTotalAmount: "1000.00",
      salePaidAmount: "300.00",
      saleCreditRemaining: "700.00",
    }),
    "Partial"
  );
  assert.equal(
    getSalePaymentStatus({
      salePaymentType: "credit",
      saleTotalAmount: "1000.00",
      salePaidAmount: "0.00",
      saleCreditRemaining: "0.00",
    }),
    "Paid"
  );
});

test("rows without paid amount still classify by payment type and credit remaining", () => {
  assert.equal(
    getSalePaymentStatus({ salePaymentType: "cash", saleTotalAmount: 100 }),
    "Paid"
  );
  assert.equal(
    getSalePaymentStatus({
      salePaymentType: "credit",
      saleTotalAmount: 100,
      saleCreditRemaining: 100,
    }),
    "Unpaid"
  );
  assert.equal(
    getSalePaymentStatus({
      salePaymentType: "credit",
      saleTotalAmount: 100,
      saleCreditRemaining: 0,
    }),
    "Paid"
  );
});
