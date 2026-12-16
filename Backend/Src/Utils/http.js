// Logs the real error server-side and returns a generic payload so driver and
// schema details never reach API clients.
function serverError(res, error, context = 'request') {
  console.error(`[${context}]`, error);
  if (res.headersSent) return;
  res.status(500).json({ message: 'Server error' });
}

module.exports = { serverError };
