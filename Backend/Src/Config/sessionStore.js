const crypto = require('crypto');
const db = require('./db');

const SESSION_TTL_HOURS = 12;
const SESSION_COOKIE = 'stm_sid';

// The cookie carries the raw token. Only its SHA-256 digest is stored so a
// leaked session table cannot be replayed as live cookies.
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function createSession(token, shopkeeperId, csrfToken) {
  const tokenHash = hashToken(token);
  await db.query(
    `DELETE FROM session WHERE createdAt <= (NOW() - INTERVAL ${SESSION_TTL_HOURS} HOUR)`
  );
  await db.query(
    'INSERT INTO session (tokenHash, shopkeeperId, csrfToken, createdAt) VALUES (?, ?, ?, NOW())',
    [tokenHash, shopkeeperId, csrfToken]
  );
}

async function getSession(token) {
  if (!token || typeof token !== 'string') return null;
  const [rows] = await db.query(
    `SELECT s.tokenHash, s.shopkeeperId, s.csrfToken, s.createdAt, k.username, k.role
       FROM session s
       JOIN shopkeeper k ON k.shopkeeperId = s.shopkeeperId
      WHERE s.tokenHash = ?
        AND s.createdAt > (NOW() - INTERVAL ${SESSION_TTL_HOURS} HOUR)
      LIMIT 1`,
    [hashToken(token)]
  );
  return rows[0] || null;
}

async function destroySession(token) {
  if (!token || typeof token !== 'string') return;
  await db.query('DELETE FROM session WHERE tokenHash = ?', [hashToken(token)]);
}

module.exports = {
  SESSION_TTL_HOURS,
  SESSION_COOKIE,
  hashToken,
  createSession,
  getSession,
  destroySession,
};
