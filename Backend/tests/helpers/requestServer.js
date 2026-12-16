const http = require('node:http');

function listen(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

function request(server, { method = 'GET', path = '/', headers = {}, body } = {}) {
  const { port } = server.address();
  const payload =
    body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
  const requestHeaders = {
    ...(payload !== null
      ? {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
        }
      : {}),
    ...headers,
  };

  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path, headers: requestHeaders },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => {
          let parsed = text;
          try {
            parsed = JSON.parse(text);
          } catch {
            // keep plain text body
          }
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: parsed,
          });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function getCookie(setCookieHeader, name) {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const match = list.find((item) => item.startsWith(`${name}=`));
  return match ? match.split(';')[0] : null;
}

module.exports = { listen, request, close, getCookie };
