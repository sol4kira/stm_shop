import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRequestHeaders,
  getCsrfToken,
  isAuthEndpoint,
  isStateChangingMethod,
  notifyUnauthorized,
  setCsrfToken,
  setUnauthorizedHandler,
  sortHeaders,
} from "./auth.js";

test("csrf token is kept in memory and cleared with a falsy value", () => {
  setCsrfToken("abc123");
  assert.equal(getCsrfToken(), "abc123");
  setCsrfToken(null);
  assert.equal(getCsrfToken(), null);
  setCsrfToken("");
  assert.equal(getCsrfToken(), null);
});

test("state-changing detection only flags writes", () => {
  for (const method of ["GET", "get", "HEAD", "OPTIONS", undefined, ""]) {
    assert.equal(isStateChangingMethod(method), false, `${method} is safe`);
  }
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
    assert.equal(isStateChangingMethod(method), true, `${method} is a write`);
  }
});

test("buildRequestHeaders adds JSON content type for bodies and csrf for writes", () => {
  setCsrfToken("csrf-token");
  const headers = buildRequestHeaders({
    method: "POST",
    headers: { Accept: "application/json" },
    body: JSON.stringify({ a: 1 }),
  });
  assert.equal(headers["Content-Type"], "application/json");
  assert.equal(headers["X-CSRF-Token"], "csrf-token");
  assert.equal(headers.Accept, "application/json");

  const getHeaders = buildRequestHeaders({ method: "GET" });
  assert.deepEqual(getHeaders, {});
  assert.equal(getHeaders["X-CSRF-Token"], undefined);

  const custom = buildRequestHeaders({
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(custom["content-type"], "application/json");
  assert.equal(custom["Content-Type"], undefined);
  assert.equal(custom["X-CSRF-Token"], "csrf-token");
  setCsrfToken(null);
});

test("buildRequestHeaders does not add csrf when no token is loaded", () => {
  setCsrfToken(null);
  const headers = buildRequestHeaders({ method: "DELETE" });
  assert.equal(headers["X-CSRF-Token"], undefined);
});

test("unauthorized handler is registered and can be removed", () => {
  let calls = 0;
  setUnauthorizedHandler(() => {
    calls += 1;
  });
  notifyUnauthorized();
  assert.equal(calls, 1);
  setUnauthorizedHandler(null);
  notifyUnauthorized();
  assert.equal(calls, 1);
  setUnauthorizedHandler("not a function");
  notifyUnauthorized();
  assert.equal(calls, 1);
  setUnauthorizedHandler(null);
});

test("auth bootstrap endpoints are excluded from global 401 handling", () => {
  assert.equal(isAuthEndpoint("http://localhost:3000/api/auth/me"), true);
  assert.equal(isAuthEndpoint("/api/auth/login"), true);
  assert.equal(isAuthEndpoint("/api/auth/login?x=1"), true);
  assert.equal(isAuthEndpoint("/api/auth/lock"), false);
  assert.equal(isAuthEndpoint("/api/products"), false);
});

test("sortHeaders returns stable key order", () => {
  assert.deepEqual(
    sortHeaders({ "X-CSRF-Token": "t", "Content-Type": "application/json" }),
    [
      ["Content-Type", "application/json"],
      ["X-CSRF-Token", "t"],
    ]
  );
});
