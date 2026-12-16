const assert = require('node:assert/strict');
const test = require('node:test');

const { buildPoolConfig } = require('../Src/Config/dbConfig');

const baseEnv = {
  db_Username: 'app',
  db_Password: 'secret',
  db_Host: '127.0.0.1',
  db_Port: '3306',
  db_Database: 'stm_shop',
};

test('loopback without TLS allows RSA public key retrieval for caching_sha2_password', () => {
  for (const host of ['127.0.0.1', 'localhost', '::1']) {
    const config = buildPoolConfig({ ...baseEnv, db_Host: host });
    assert.equal(config.allowPublicKeyRetrieval, true, host);
    assert.equal(config.ssl, undefined, host);
  }
});

test('remote host without TLS never allows public key retrieval', () => {
  const config = buildPoolConfig({ ...baseEnv, db_Host: 'db.example.com' });
  assert.equal(config.allowPublicKeyRetrieval, undefined);
  assert.equal(config.ssl, undefined);
});

test('a CA enables verified TLS and skips key retrieval everywhere', () => {
  const config = buildPoolConfig({
    ...baseEnv,
    db_Host: 'db.example.com',
    db_SSL_CA: '-----BEGIN CERTIFICATE-----\\nabc\\n-----END CERTIFICATE-----',
  });
  assert.equal(config.ssl.rejectUnauthorized, true);
  assert.equal(config.ssl.ca, '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----');
  assert.equal(config.allowPublicKeyRetrieval, undefined);
});

test('pool config keeps the connection settings and never disables TLS verification', () => {
  const config = buildPoolConfig(baseEnv);
  assert.equal(config.user, 'app');
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, '3306');
  assert.equal(config.database, 'stm_shop');
  assert.equal(config.connectionLimit, 10);
  assert.ok(!JSON.stringify(config).includes('"rejectUnauthorized":false'));
});
