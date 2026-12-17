import { apiFetch } from "../../client.js";

export const REQUEST_TIMEOUT_MS = 15000;

export class RequestError extends Error {
  constructor(message, { status = 0, timedOut = false, aborted = false } = {}) {
    super(message);
    this.name = "RequestError";
    this.status = status;
    this.timedOut = timedOut;
    this.aborted = aborted;
  }
}

// One request wrapper for every screen: JSON body, timeout via AbortController,
// optional caller signal, and a parsed server error message.
export async function requestJson(url, options = {}) {
  const {
    method = "GET",
    headers,
    body,
    signal,
    timeoutMs = REQUEST_TIMEOUT_MS,
  } = options;

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", forwardAbort, { once: true });
  }

  let payload;
  if (body !== undefined && body !== null) {
    payload = typeof body === "string" ? body : JSON.stringify(body);
  }

  try {
    const response = await apiFetch(url, {
      method,
      headers,
      body: payload,
      signal: controller.signal,
    });
    // Read the body before checking status so a timeout/abort during body
    // transfer still fails the request instead of looking like an empty success.
    const rawText = await response.text();
    const contentType = response.headers.get("content-type") || "";
    let data = {};

    if (rawText) {
      if (contentType.includes("application/json")) {
        try {
          data = JSON.parse(rawText);
        } catch {
          if (response.ok) {
            throw new RequestError("Unexpected response from the server.");
          }
        }
      } else if (response.ok) {
        // A 200 HTML page (for example an SPA rewrite catching /api) must not
        // be mistaken for an empty JSON payload.
        throw new RequestError("Unexpected response from the server.");
      }
    }

    if (!response.ok) {
      throw new RequestError(data?.message || `Request failed (${response.status})`, {
        status: response.status,
      });
    }
    return data;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    if (timedOut) {
      throw new RequestError("The request timed out. Please try again.", {
        timedOut: true,
      });
    }
    if (error?.name === "AbortError") {
      throw new RequestError("The request was cancelled.", { aborted: true });
    }
    throw new RequestError(
      error?.message || "Network error. Check the connection and try again."
    );
  } finally {
    clearTimeout(timeoutId);
    if (signal) signal.removeEventListener("abort", forwardAbort);
  }
}
