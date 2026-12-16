const mySql = require('mysql2');
require('dotenv').config({ path: require('path').join(process.cwd(), '.env'), quiet: true });

const { buildPoolConfig } = require('./dbConfig');

const pool = mySql.createPool(buildPoolConfig(process.env));

module.exports = pool.promise();
