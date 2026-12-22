const DEFAULT_MAX_CUSTOMER_DEBT = 50000;
const MAX_CUSTOMER_DEBT_KEY = 'max_customer_debt';

// Returns the configured limit as a number. Missing/invalid rows fall back to
// the default so a bad row cannot accidentally disable the credit block.
async function getMaxCustomerDebt(queryable) {
  const [rows] = await queryable.query(
    'SELECT settingValue FROM shop_setting WHERE settingKey = ? LIMIT 1',
    [MAX_CUSTOMER_DEBT_KEY]
  );
  const value = Number(rows?.[0]?.settingValue);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_MAX_CUSTOMER_DEBT;
}

async function setMaxCustomerDebt(queryable, amount) {
  await queryable.query(
    `INSERT INTO shop_setting (settingKey, settingValue)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE settingValue = VALUES(settingValue)`,
    [MAX_CUSTOMER_DEBT_KEY, amount]
  );
}

module.exports = {
  DEFAULT_MAX_CUSTOMER_DEBT,
  MAX_CUSTOMER_DEBT_KEY,
  getMaxCustomerDebt,
  setMaxCustomerDebt,
};
