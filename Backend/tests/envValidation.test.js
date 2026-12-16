const test = require('node:test');
const assert = require('node:assert/strict');

const { validateEnv, REQUIRED_DB_ENV } = require('../Src/Config/env');

function completeEnv(overrides = {}) {
  return {
    db_Username: 'app',
    db_Password: 'secret',
    db_Host: '127.0.0.1',
    db_Port: '3306',
    db_Database: 'stm_shop',
    ...overrides,
  };
}

test('validateEnv accepts a complete db_* environment', () => {
  assert.doesNotThrow(() => validateEnv(completeEnv()));
});

test('validateEnv names every missing db_* variable and never its value', () => {
  let thrown;
  try {
    validateEnv({ db_Username: 'app', db_Password: 'super-secret-value', db_Database: ' ' });
  } catch (error) {
    thrown = error;
  }

  assert.ok(thrown instanceof Error);
  for (const key of ['db_Host', 'db_Port', 'db_Database']) {
    assert.ok(thrown.message.includes(key), key);
  }
  assert.ok(!thrown.message.includes('super-secret-value'));
  assert.ok(!thrown.message.includes('db_Username'));
  assert.deepEqual(
    [...REQUIRED_DB_ENV].sort(),
    ['db_Database', 'db_Host', 'db_Password', 'db_Port', 'db_Username']
  );
});

test('the server process exits at boot when db_* variables are missing', () => {
  const { spawnSync } = require('node:child_process');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');

  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stm-no-env-'));
  const serverPath = path.resolve(__dirname, '../Src/server.js');
  const env = { ...process.env };
  for (const key of REQUIRED_DB_ENV) delete env[key];
  delete env.PORT;

  try {
    const result = spawnSync(process.execPath, [serverPath], {
      cwd: emptyDir,
      env,
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1, `stdout: ${result.stdout}\nstderr: ${result.stderr}`);
    assert.match(result.stderr, /Missing required environment variables/);
    assert.match(result.stderr, /db_Host/);
    assert.ok(!result.stdout.includes('Server running'));
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }
});
