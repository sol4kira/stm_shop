const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createRequireAuth,
  requireCsrf,
  timingSafeEqualStrings,
} = require('../Src/Middleware/auth.js');

function makeRes() {
  return {
    statusCode: 200,
    body: undefined,
    headers: {},
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
  };
}

function makeReq({ method = 'GET', contentType, csrf, session } = {}) {
  const headers = {};
  if (csrf !== undefined) headers['x-csrf-token'] = csrf;
  return {
    method,
    cookies: {},
    session,
    get(name) {
      return headers[String(name).toLowerCase()];
    },
    is(type) {
      return contentType === type;
    },
  };
}

test('requireAuth returns 401 without session and 500 without leaking errors', async () => {
  let nextCalled = false;
  const res = makeRes();
  const middleware = createRequireAuth({ getSession: async () => null });
  await middleware(makeReq(), res, () => {
    nextCalled = true;
  });
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);

  const originalError = console.error;
  console.error = () => {};
  try {
    const failing = createRequireAuth({
      getSession: async () => {
        throw new Error('ER_ACCESS_DENIED secret table details');
      },
    });
    const errorRes = makeRes();
    await failing(makeReq(), errorRes, () => {});
    assert.equal(errorRes.statusCode, 500);
    assert.deepEqual(errorRes.body, { message: 'Server error' });
    assert.ok(!JSON.stringify(errorRes.body).includes('secret'));
  } finally {
    console.error = originalError;
  }
});

test('requireAuth attaches session data and calls next', async () => {
  const session = { shopkeeperId: 3, username: 'keeper', csrfToken: 'abc' };
  const req = makeReq();
  const res = makeRes();
  let nextCalled = false;
  const middleware = createRequireAuth({ getSession: async () => session });
  await middleware(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(req.shopkeeperId, 3);
  assert.equal(req.session, session);
});

test('requireCsrf enforces JSON content type and matching token on writes only', () => {
  const session = { csrfToken: 'f'.repeat(64) };
  let nextCalls = 0;
  const next = () => {
    nextCalls += 1;
  };

  requireCsrf(makeReq({ method: 'GET' }), makeRes(), next);
  assert.equal(nextCalls, 1);

  const badTypeRes = makeRes();
  requireCsrf(
    makeReq({ method: 'POST', contentType: 'application/x-www-form-urlencoded', csrf: session.csrfToken, session }),
    badTypeRes,
    next
  );
  assert.equal(badTypeRes.statusCode, 415);
  assert.equal(nextCalls, 1);

  const missingRes = makeRes();
  requireCsrf(makeReq({ method: 'POST', contentType: 'application/json', session }), missingRes, next);
  assert.equal(missingRes.statusCode, 403);

  const wrongRes = makeRes();
  requireCsrf(
    makeReq({ method: 'DELETE', contentType: 'application/json', csrf: 'x', session }),
    wrongRes,
    next
  );
  assert.equal(wrongRes.statusCode, 403);

  const okRes = makeRes();
  requireCsrf(
    makeReq({ method: 'POST', contentType: 'application/json', csrf: session.csrfToken, session }),
    okRes,
    next
  );
  assert.equal(nextCalls, 2);
  assert.equal(okRes.statusCode, 200);
});

test('timingSafeEqualStrings handles missing or differing lengths', () => {
  assert.equal(timingSafeEqualStrings(undefined, 'abc'), false);
  assert.equal(timingSafeEqualStrings('abc', 'abcd'), false);
  assert.equal(timingSafeEqualStrings('abc', 'abc'), true);
  assert.equal(timingSafeEqualStrings('abc', 'abd'), false);
});
