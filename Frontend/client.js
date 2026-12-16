import {
  buildRequestHeaders,
  isAuthEndpoint,
  notifyUnauthorized,
} from "./src/utils/auth";

// Empty string keeps requests same-origin (Vite dev proxy and Vercel rewrite).
export const API_URL = import.meta.env.VITE_API_URL || "";

// Shared API fetch: always sends the session cookie, attaches the CSRF header
// on writes, and routes expired-session 401s to the auth gate.
export async function apiFetch(url, options = {}) {
  const method = options.method || "GET";
  const headers = buildRequestHeaders({
    method,
    headers: options.headers,
    body: options.body,
  });

  const response = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: "include",
  });

  if (response.status === 401 && !isAuthEndpoint(url)) {
    notifyUnauthorized();
  }

  return response;
}
