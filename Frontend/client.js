import {
  buildRequestHeaders,
  isAuthEndpoint,
  notifyUnauthorized,
} from "./src/utils/auth";

const configuredApiUrl = import.meta.env.VITE_API_URL;
if (typeof configuredApiUrl !== "string" || configuredApiUrl.trim() === "") {
  throw new Error(
    "VITE_API_URL is not set. Set it at build time (for example https://api.example.com, or / for a same-origin proxy)."
  );
}

// "/" means same-origin (Vite dev proxy or Vercel rewrite), so normalize it to
// an empty prefix; absolute URLs lose any trailing slash.
export const API_URL =
  configuredApiUrl.trim() === "/" ? "" : configuredApiUrl.trim().replace(/\/+$/, "");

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
