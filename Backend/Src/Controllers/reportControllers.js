const defaultDb = require('../Config/db');
const { serverError } = require('../Utils/http.js');

// Earliest transaction across both ledgers. The report year picker uses this
// so the list starts at the shop's first real data instead of a fixed lookback.
function createReportController(db = defaultDb) {
    return {
        getDataRange: async (req, res) => {
            try {
                const [rows] = await db.query(
                    `SELECT DATE_FORMAT(MIN(d), '%Y-%m-%d') AS earliestDate
                     FROM (
                         SELECT MIN(saleDate) AS d FROM sale
                         UNION ALL
                         SELECT MIN(purchaseDate) AS d FROM purchase
                     ) AS transactions`
                );
                res.status(200).json({ earliestDate: rows[0]?.earliestDate || null });
            } catch (error) {
                return serverError(res, error, 'reportControllers');
            }
        },
    };
}

const reportController = createReportController();
reportController.createReportController = createReportController;

module.exports = reportController;
