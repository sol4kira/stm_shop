import assert from "node:assert/strict";
import test from "node:test";
import { createRequestId } from "./requestId.js";

test("createRequestId returns a unique non-empty key", () => {
  const first = createRequestId("sale");
  const second = createRequestId("sale");

  assert.equal(typeof first, "string");
  assert.ok(first.length > 0);
  assert.notEqual(first, second);
});

test("createRequestId carries the prefix on its fallback path", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const setCrypto = (value) => {
    Object.defineProperty(globalThis, "crypto", { value, configurable: true, writable: true });
  };

  try {
    // Simulate a context without randomUUID to exercise the fallback.
    setCrypto({ getRandomValues: (bytes) => bytes.fill(7) });
    assert.equal(createRequestId("purchase"), `purchase-${"07".repeat(16)}`);

    setCrypto(undefined);
    assert.match(createRequestId("sale"), /^sale-[0-9a-f]{32}$/);
  } finally {
    if (descriptor) {
      Object.defineProperty(globalThis, "crypto", descriptor);
    } else {
      delete globalThis.crypto;
    }
  }
});
