import { useCallback, useEffect, useRef, useState } from "react";
import { requestJson } from "../api/request";
import { createRequestId } from "../utils/requestId";

// Shared pending guard for mutating buttons. One requestId is created per
// intent and reused on retry; it is only cleared after confirmed success or
// when the caller resets the form.
export function useMutation() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingRef = useRef(false);
  const mountedRef = useRef(false);
  const controllerRef = useRef(null);
  const requestIdRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  const reset = useCallback(() => {
    requestIdRef.current = null;
    if (mountedRef.current) setError("");
  }, []);

  const clearError = useCallback(() => {
    if (mountedRef.current) setError("");
  }, []);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
  }, []);

  const run = useCallback(async (url, options = {}) => {
    if (pendingRef.current) {
      return { ok: false, skipped: true, error: "A request is already in progress." };
    }

    const { body, requestPrefix = "req", ...requestOptions } = options;
    if (!requestIdRef.current) {
      requestIdRef.current = createRequestId(requestPrefix);
    }
    const requestId = requestIdRef.current;

    const controller = new AbortController();
    controllerRef.current = controller;
    pendingRef.current = true;
    if (mountedRef.current) {
      setPending(true);
      setError("");
    }

    try {
      const payload =
        body === undefined || body === null
          ? undefined
          : { ...body, requestId };
      const data = await requestJson(url, {
        ...requestOptions,
        body: payload,
        signal: controller.signal,
      });
      requestIdRef.current = null;
      return { ok: true, data };
    } catch (err) {
      if (err?.aborted) {
        return { ok: false, aborted: true };
      }
      const message = err?.message || "Request failed. Please try again.";
      if (mountedRef.current) setError(message);
      return { ok: false, error: message };
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        pendingRef.current = false;
        if (mountedRef.current) setPending(false);
      }
    }
  }, []);

  return { pending, error, run, cancel, reset, clearError, setError };
}
