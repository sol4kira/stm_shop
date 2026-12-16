const mySql = require('mysql2');
require('dotenv').config({ path: require('path').join(process.cwd(), '.env'), quiet: true });

const sslCa = process.env.db_SSL_CA || process.env.DB_SSL_CA;

const poolConfig = {
  user: process.env.db_Username,
  host: process.env.db_Host,
  port: process.env.db_Port,
  password: process.env.db_Password,
  database: process.env.db_Database,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
};

// Local/co-located MySQL does not use TLS. Only enable TLS with real
// certificate verification when a CA is supplied; never disable verification.
if (sslCa) {
  poolConfig.ssl = {
    rejectUnauthorized: true,
    ca: sslCa.replace(/\\n/g, '\n'),
  };
}

const pool = mySql.createPool(poolConfig);

module.exports = pool.promise();
