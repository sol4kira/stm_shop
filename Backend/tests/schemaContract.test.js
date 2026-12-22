// Guards the canonical schema in DataBase/schema.sql. The schema is the only
// provisioning source for a fresh database, so a missing column or constraint
// here becomes a runtime failure on the first sale, purchase, or product
// create. These are text assertions on purpose: they run without a database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const schemaPath = path.resolve(__dirname, '../DataBase/schema.sql');
const schema = fs.readFileSync(schemaPath, 'utf8');

// Returns the column/constraint body of one CREATE TABLE block. Every table
// must end with ENGINE=... so the non-greedy match stops at the right paren.
function tableBlock(name) {
  const pattern = new RegExp(
    `CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?\`?${name}\`?\\s*\\(([\\s\\S]*?)\\)\\s*ENGINE`,
    'i'
  );
  const match = pattern.exec(schema);
  assert.ok(match, `expected a CREATE TABLE block for ${name} ending in ENGINE=...`);
  return match[1];
}

test('schema provisions its own database so an empty server can apply it', () => {
  assert.notEqual(
    schema.charCodeAt(0),
    0xfeff,
    'a byte-order mark makes mysql reject the first statement'
  );
  assert.match(
    schema,
    /CREATE\s+DATABASE\s+IF\s+NOT\s+EXISTS\s+`?stm_shop`?/i,
    'schema.sql must create the database it uses'
  );
  assert.match(schema, /^\s*USE\s+`?stm_shop`?\s*;/im, 'schema.sql must select the database');
});

test('every table is InnoDB with an explicit utf8mb4 charset', () => {
  const createCount = (schema.match(/^CREATE\s+TABLE\s+\w+/gim) || []).length;
  const engineCount = (schema.match(/ENGINE\s*=\s*InnoDB/gi) || []).length;
  assert.ok(createCount > 0, 'schema must create tables');
  assert.equal(engineCount, createCount, 'every CREATE TABLE needs ENGINE=InnoDB');
  assert.equal(
    (schema.match(/CHARSET\s*=\s*utf8mb4/gi) || []).length,
    createCount,
    'every CREATE TABLE needs CHARSET=utf8mb4'
  );
});

test('product carries the archive flag and a nullable-safe description', () => {
  const product = tableBlock('product');
  assert.match(product, /isActive\s+tinyint\(1\)\s+not null\s+default\s+1/i);
  assert.match(product, /productDescription\s+varchar\(255\)\s+not null\s+default\s+''/i);
  assert.match(product, /productName\s+varchar\(120\)\s+not null/i, 'product names need room');
});

test('product stores one fixed unit and decimal quantities', () => {
  const product = tableBlock('product');
  assert.match(
    product,
    /productUnit\s+enum\(\s*'ctn'\s*,\s*'pec'\s*,\s*'mt'\s*\)\s+not null\s+default\s+'pec'/i,
    'productUnit must allow carton, piece, or meter and default to piece'
  );
  assert.match(
    product,
    /productQuantity\s+decimal\(12,3\)\s+not null\s+default\s+0/i,
    'productQuantity must support up to three meter decimals'
  );
});

test('sale and purchase line quantities support up to three decimals', () => {
  assert.match(tableBlock('sale_item'), /quantity\s+decimal\(12,3\)\s+not null/i);
  assert.match(tableBlock('purchase_item'), /quantity\s+decimal\(12,3\)\s+not null/i);
});

test('customer and supplier carry the archive flag and wider names', () => {
  for (const table of ['customer', 'supplier']) {
    const block = tableBlock(table);
    assert.match(block, /isActive\s+tinyint\(1\)\s+not null\s+default\s+1/i, `${table}.isActive`);
    assert.match(block, new RegExp(`${table}Name\\s+varchar\\(120\\)\\s+not null`, 'i'), `${table} name width`);
  }
});

test('customer and supplier carry TIN and company represented', () => {
  const customer = tableBlock('customer');
  assert.match(customer, /customerTin\s+varchar\(64\)\s+not null\s+default\s+''/i);
  assert.match(customer, /customerCompany\s+varchar\(120\)\s+not null\s+default\s+''/i);

  const supplier = tableBlock('supplier');
  assert.match(supplier, /supplierTin\s+varchar\(64\)\s+not null\s+default\s+''/i);
  assert.match(supplier, /supplierCompany\s+varchar\(120\)\s+not null\s+default\s+''/i);
});

test('shopkeeper accounts carry an owner or sales role defaulting to owner', () => {
  const shopkeeper = tableBlock('shopkeeper');
  assert.match(
    shopkeeper,
    /role\s+enum\(\s*'owner'\s*,\s*'sales'\s*\)\s+not null\s+default\s+'owner'/i
  );
});

test('shop settings store the default 50,000 ETB customer debt limit', () => {
  const settings = tableBlock('shop_setting');
  assert.match(settings, /settingKey\s+varchar\(64\)\s+not null/i);
  assert.match(settings, /settingValue\s+varchar\(255\)\s+not null/i);
  assert.match(settings, /PRIMARY\s+KEY\s*\(\s*settingKey\s*\)/i);
  assert.match(
    schema,
    /INSERT\s+(?:IGNORE\s+)?INTO\s+shop_setting\s*\(\s*settingKey\s*,\s*settingValue\s*\)\s*VALUES\s*\(\s*'max_customer_debt'\s*,\s*'50000\.00'\s*\)/i
  );
});

test('the walk-in customer sentinel is seeded at id 0', () => {
  assert.match(schema, /SET\s+SESSION\s+sql_mode\s*=\s*CONCAT/i, 'must extend sql_mode for the seed');
  assert.match(schema, /NO_AUTO_VALUE_ON_ZERO/, 'id 0 needs NO_AUTO_VALUE_ON_ZERO');
  assert.match(
    schema,
    /INSERT\s+(?:IGNORE\s+)?INTO\s+customer\s*\(([^)]*customerId[^)]*)\)\s*VALUES\s*\(\s*0\s*,\s*'Walk-in Customer'/i,
    'customer id 0 must be the walk-in row'
  );
  assert.match(schema, /ALTER\s+TABLE\s+customer\s+AUTO_INCREMENT\s*=\s*1/i, 'real customers must start at 1');
});

test('there is no walk-in supplier: a purchase always names a registered supplier', () => {
  assert.doesNotMatch(schema, /Walk-in Supplier/i);
  assert.doesNotMatch(
    schema,
    /INSERT\s+(?:IGNORE\s+)?INTO\s+supplier\b/i,
    'supplier rows are created by the app, never seeded'
  );
});

test('credit tables keep the original amount next to the remaining balance', () => {
  assert.match(tableBlock('sale_credit'), /saleCreditOriginalAmount\s+decimal\(10,2\)\s+not null/i);
  assert.match(tableBlock('purchase_credit'), /purchaseCreditOriginalAmount\s+decimal\(10,2\)\s+not null/i);
});

test('credit due dates are removed from both credit tables', () => {
  for (const table of ['sale_credit', 'purchase_credit']) {
    assert.doesNotMatch(tableBlock(table), /DueDate/i, `${table} must not have a due-date column`);
  }
  assert.doesNotMatch(schema, /saleCreditDueDate|purchaseCreditDueDate/i);
});

test('every foreign key declares an explicit ON DELETE action', () => {
  const foreignKeys = (schema.match(/FOREIGN\s+KEY/gi) || []).length;
  const onDeletes = (schema.match(/ON\s+DELETE/gi) || []).length;
  assert.ok(foreignKeys > 0, 'schema must declare foreign keys');
  assert.equal(onDeletes, foreignKeys, 'every FOREIGN KEY needs ON DELETE RESTRICT or CASCADE');
  for (const table of [
    'customer', 'supplier', 'product', 'sale', 'sale_item', 'sale_payment',
    'sale_credit', 'sale_credit_payment', 'purchase', 'purchase_item',
    'purchase_payment', 'purchase_credit', 'purchase_credit_payment',
  ]) {
    assert.doesNotMatch(tableBlock(table), /ON\s+DELETE\s+CASCADE/i, `${table} must restrict deletes`);
  }
});

test('money and quantity columns are guarded by CHECK constraints', () => {
  const product = tableBlock('product');
  assert.match(product, /CHECK\s*\(\s*productPurchasingPrice\s*>=\s*0\s*\)/i);
  assert.match(product, /CHECK\s*\(\s*productSellingPrice\s*>=\s*0\s*\)/i);
  assert.match(product, /CHECK\s*\(\s*productQuantity\s*>=\s*0\s*\)/i);
  assert.match(product, /CHECK\s*\(\s*isActive\s+IN\s*\(\s*0\s*,\s*1\s*\)\s*\)/i);

  assert.match(tableBlock('sale_item'), /CHECK\s*\(\s*quantity\s*>\s*0\s*\)/i);
  assert.match(tableBlock('sale_credit'), /CHECK\s*\(\s*saleCreditAmount\s*>=\s*0\s*\)/i);
  assert.match(tableBlock('purchase_credit'), /CHECK\s*\(\s*purchaseCreditAmount\s*>=\s*0\s*\)/i);
  assert.match(tableBlock('sale_payment'), /CHECK\s*\(\s*salePaymentAmount\s*>=\s*0\s*\)/i);
  assert.match(tableBlock('purchase_payment'), /CHECK\s*\(\s*purchasePaymentAmount\s*>=\s*0\s*\)/i);
});

test('history lookups are indexed by date, customer, and supplier without due dates', () => {
  assert.match(tableBlock('sale'), /INDEX\s+\w+\s*\(\s*saleDate\s*\)/i);
  assert.match(tableBlock('purchase'), /INDEX\s+\w+\s*\(\s*purchaseDate\s*\)/i);
  assert.doesNotMatch(tableBlock('sale_credit'), /DueDate/i);
  assert.doesNotMatch(tableBlock('purchase_credit'), /DueDate/i);
});

test('idempotency keys stay unique per sale, purchase, and credit payment', () => {
  assert.match(tableBlock('sale'), /UNIQUE\s+KEY\s+\w+\s*\(\s*requestId\s*\)/i);
  assert.match(tableBlock('purchase'), /UNIQUE\s+KEY\s+\w+\s*\(\s*requestId\s*\)/i);
  assert.match(
    tableBlock('sale_credit_payment'),
    /UNIQUE\s+KEY\s+\w+\s*\(\s*saleCreditId\s*,\s*requestId\s*\)/i
  );
  assert.match(
    tableBlock('purchase_credit_payment'),
    /UNIQUE\s+KEY\s+\w+\s*\(\s*purchaseCreditId\s*,\s*requestId\s*\)/i
  );
});
