const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

process.env.NODE_ENV = 'test';

const { createApp } = require('../Src/server.js');
const { listen, request, close } = require('./helpers/requestServer.js');

test('health runs a database round-trip and returns 200 when the database answers', async () => {
  const calls = [];
  const db = {
    async query(sql) {
      calls.push(sql);
      return [[{ ok: 1 }]];
    },
  };
  const server = await listen(createApp({ db }));
  try {
    const res = await request(server, { path: '/api/health' });
    assert.equal(res.status, 200);
    assert.equal(res.body, 'OK');
    assert.match(calls[0], /^\s*SELECT\s+1\s*$/i);
  } finally {
    await close(server);
  }
});

test('health returns a generic 503 when the database is unreachable', async () => {
  const db = {
    async query() {
      throw new Error('connect ECONNREFUSED 127.0.0.1:3306 secret-detail');
    },
  };
  const server = await listen(createApp({ db }));
  try {
    const res = await request(server, { path: '/api/health' });
    assert.equal(res.status, 503);
    assert.deepEqual(res.body, { message: 'Service unavailable' });
    assert.ok(!JSON.stringify(res.body).includes('ECONNREFUSED'));
  } finally {
    await close(server);
  }
});

test('the server binds all interfaces for deployment', () => {
  const source = fs.readFileSync('Src/server.js', 'utf8');
  assert.match(source, /app\.listen\(\s*PORT\s*,\s*['"]0\.0\.0\.0['"]/);
});
