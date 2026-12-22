// Creates or updates a shopkeeper login from environment variables so no
// plaintext password appears in shell history, source, or SQL files.
//
// Usage:
//   SHOPKEEPER_USERNAME=keeper SHOPKEEPER_PASSWORD=... npm run seed:shopkeeper
//   SHOPKEEPER_ROLE=sales SHOPKEEPER_USERNAME=sales1 SHOPKEEPER_PASSWORD=... npm run seed:shopkeeper
// Or put the values in Backend/.env (git-ignored) and run:
//   npm run seed:shopkeeper
//
// SHOPKEEPER_ROLE is optional: 'owner' (full interface) or 'sales'
// (restricted interface); it defaults to 'owner'.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const argon2 = require('argon2');
const db = require('../Src/Config/db');

const MIN_PASSWORD_LENGTH = 8;
const MAX_USERNAME_LENGTH = 64;
const ALLOWED_ROLES = new Set(['owner', 'sales']);

async function main() {
  const username = (process.env.SHOPKEEPER_USERNAME || '').trim();
  const password = process.env.SHOPKEEPER_PASSWORD || '';
  const role = (process.env.SHOPKEEPER_ROLE || 'owner').trim().toLowerCase();

  if (!username || username.length > MAX_USERNAME_LENGTH) {
    throw new Error(`SHOPKEEPER_USERNAME is required (max ${MAX_USERNAME_LENGTH} chars).`);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`SHOPKEEPER_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (!ALLOWED_ROLES.has(role)) {
    throw new Error('SHOPKEEPER_ROLE must be "owner" or "sales".');
  }

  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await db.query(
    `INSERT INTO shopkeeper (username, passwordHash, role)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE passwordHash = VALUES(passwordHash), role = VALUES(role)`,
    [username, passwordHash, role]
  );
  console.log(`Shopkeeper "${username}" saved with role "${role}".`);
}

main()
  .catch((error) => {
    console.error(`Failed to seed shopkeeper: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await db.end();
    } catch {
      // Pool may already be closed when connection setup failed.
    }
  });
