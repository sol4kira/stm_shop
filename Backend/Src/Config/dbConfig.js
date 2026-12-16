const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function buildPoolConfig(env) {
  const sslCa = env.db_SSL_CA || env.DB_SSL_CA;
  const config = {
    user: env.db_Username,
    host: env.db_Host,
    port: env.db_Port,
    password: env.db_Password,
    database: env.db_Database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
  };

  // Local/co-located MySQL does not use TLS. Only enable TLS with real
  // certificate verification when a CA is supplied; never disable verification.
  if (sslCa) {
    config.ssl = {
      rejectUnauthorized: true,
      ca: sslCa.replace(/\\n/g, '\n'),
    };
  } else if (LOOPBACK_HOSTS.has(String(env.db_Host || '').toLowerCase())) {
    // MySQL 8 defaults to caching_sha2_password, which needs the server's RSA
    // public key on a first-time auth over a non-TLS connection. Over loopback
    // there is no network path to intercept, so let the driver request it.
    // Remote hosts still need a CA (TLS) or the driver fails closed.
    config.allowPublicKeyRetrieval = true;
  }

  return config;
}

module.exports = { buildPoolConfig, LOOPBACK_HOSTS };
