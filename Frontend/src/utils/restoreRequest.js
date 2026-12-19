// POST restore endpoints still pass through the JSON-body CSRF guard, so send
// an explicit empty JSON object even though restore needs no fields.
export function buildRestoreRequest(requestPrefix) {
  return { method: "POST", body: {}, requestPrefix };
}
