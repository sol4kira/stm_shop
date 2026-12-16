// Logs the real error server-side and returns a generic payload so driver and
// schema details never reach API clients. The correlation id (set by the
// request-id middleware) is in the response header and this log line only.
function serverError(res, error, context = 'request') {
  const requestId = res && res.locals ? res.locals.requestId : undefined;
  console.error(`[${context}]${requestId ? ` requestId=${requestId}` : ''}`, error);
  if (res.headersSent) return;
  res.status(500).json({ message: 'Server error' });
}

module.exports = { serverError };
