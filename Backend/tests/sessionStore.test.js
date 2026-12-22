const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');

function loadSessionStore(dbMock) {
  const dbPath = path.resolve(__dirname, '../Src/Config/db.js');
  const storePath = path.resolve(__dirname, '../Src/Config/sessionStore.js');
  delete require.cache[dbPath];
  delete require.cache[storePath];
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: dbMock,
  };
  return require(storePath);
}

test('createSession stores only the hashed token and deletes expired sessions first', async () => {
  const calls = [];
  const dbMock = {
    async query(sql, params) {
      calls.push({ sql, params });
      return [[]];
    },
  };
  const store = loadSessionStore(dbMock);
  const token = 'a'.repeat(64);
  const csrf = 'b'.repeat(64);
  await store.createSession(token, 7, csrf);

  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /DELETE FROM session/);
  assert.match(calls[1].sql, /INSERT INTO session/);
  const [storedHash, shopkeeperId, storedCsrf] = calls[1].params;
  assert.equal(shopkeeperId, 7);
  assert.equal(storedCsrf, csrf);
  assert.notEqual(storedHash, token);
  assert.equal(storedHash, crypto.createHash('sha256').update(token).digest('hex'));
});

test('getSession queries by hashed token and returns null without a token', async () => {
  const calls = [];
  const dbMock = {
    async query(sql, params) {
      calls.push({ sql, params });
      return [[{ shopkeeperId: 7, username: 'keeper', role: 'sales', csrfToken: 'c'.repeat(64) }]];
    },
  };
  const store = loadSessionStore(dbMock);

  assert.equal(await store.getSession(undefined), null);
  assert.equal(calls.length, 0);

  const token = 'd'.repeat(64);
  const session = await store.getSession(token);
  assert.equal(session.shopkeeperId, 7);
  assert.equal(session.role, 'sales');
  assert.match(calls[0].sql, /k\.role/);
  assert.ok(calls[0].sql.includes('createdAt >'));
  assert.equal(calls[0].params[0], crypto.createHash('sha256').update(token).digest('hex'));
});

test('destroySession deletes only the matching hashed token', async () => {
  const calls = [];
  const dbMock = {
    async query(sql, params) {
      calls.push({ sql, params });
      return [[]];
    },
  };
  const store = loadSessionStore(dbMock);
  await store.destroySession(undefined);
  assert.equal(calls.length, 0);

  const token = 'e'.repeat(64);
  await store.destroySession(token);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /DELETE FROM session WHERE tokenHash = \?/);
  assert.equal(calls[0].params[0], crypto.createHash('sha256').update(token).digest('hex'));
});
