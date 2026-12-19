import assert from "node:assert/strict";
import test from "node:test";
import { buildRestoreRequest } from "./restoreRequest.js";

test("buildRestoreRequest returns a JSON POST body for restore requests", () => {
  const request = buildRestoreRequest("product-restore");

  assert.deepEqual(request, {
    method: "POST",
    body: {},
    requestPrefix: "product-restore",
  });
  assert.equal(JSON.stringify(request.body), "{}");
});
