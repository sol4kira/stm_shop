// Structured security-event logging. Never pass passwords, session tokens or
// request bodies into this helper.
function securityLog(event, details = {}, level = 'warn') {
  if (process.env.NODE_ENV === 'test') return;
  const entry = {
    event,
    ...details,
    at: new Date().toISOString(),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'info') console.info(line);
  else console.warn(line);
}

module.exports = { securityLog };
