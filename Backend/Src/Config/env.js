// Values the backend cannot start without. Names only: never log or return the
// values themselves, because db_Password lives in this set.
const REQUIRED_DB_ENV = Object.freeze([
  'db_Username',
  'db_Password',
  'db_Host',
  'db_Port',
  'db_Database',
]);

function validateEnv(env = process.env) {
  const missing = REQUIRED_DB_ENV.filter((key) => {
    const value = env[key];
    return typeof value !== 'string' || value.trim() === '';
  });

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

module.exports = { REQUIRED_DB_ENV, validateEnv };
