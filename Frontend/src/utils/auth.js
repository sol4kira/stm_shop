// In-memory auth transport helpers. The CSRF token lives only in JS memory and
// is re-read from /api/auth/me after a reload; it is never persisted to storage.

let csrfToken = null;
let unauthorizedHandler = null;

export function setCsrfToken(token) {
  csrfToken = typeof token === "string" && token.length > 0 ? token : null;
}

export function getCsrfToken() {
  return csrfToken;
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === "function" ? handler : null;
}

export function notifyUnauthorized() {
  if (unauthorizedHandler) unauthorizedHandler();
}

export function isStateChangingMethod(method) {
  const normalized = String(method || "GET").toUpperCase();
  return normalized !== "GET" && normalized !== "HEAD" && normalized !== "OPTIONS";
}

export function sortHeaders(headers = {}) {
  return Object.keys(headers)
    .sort()
    .map((key) => [key, headers[key]]);
}

// Adds a JSON content type for body-bearing requests (unless the caller set
// one) and attaches the session CSRF token to every state-changing request.
export function buildRequestHeaders({ method = "GET", headers = {}, body } = {}) {
  const next = { ...headers };
  const hasHeader = (name) =>
    Object.keys(next).some((key) => key.toLowerCase() === name);

  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && body !== null && !isFormData && !hasHeader("content-type")) {
    next["Content-Type"] = "application/json";
  }

  if (isStateChangingMethod(method) && csrfToken && !hasHeader("x-csrf-token")) {
    next["X-CSRF-Token"] = csrfToken;
  }

  return next;
}

export function isAuthEndpoint(url) {
  return /\/api\/auth\/(me|login)(\?|$)/.test(String(url));
}
