const db = require('../Config/db');
const { serverError } = require('../Utils/http.js');
const { toCents, centsToAmount, centsToNumber } = require('../Utils/money.js');
const { getMaxCustomerDebt, setMaxCustomerDebt } = require('../Utils/settings.js');

const getSettings = async (req, res) => {
  try {
    res.status(200).json({ maxCustomerDebt: await getMaxCustomerDebt(db) });
  } catch (error) {
    return serverError(res, error, 'settingsControllers');
  }
};

const updateSettings = async (req, res) => {
  try {
    const cents = toCents(req.body?.maxCustomerDebt);
    if (cents === null) {
      return res.status(400).json({
        message: 'A valid non-negative debt limit is required',
      });
    }
    await setMaxCustomerDebt(db, centsToAmount(cents));
    res.status(200).json({ maxCustomerDebt: centsToNumber(cents) });
  } catch (error) {
    return serverError(res, error, 'settingsControllers');
  }
};

module.exports = { getSettings, updateSettings };
