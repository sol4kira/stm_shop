const express = require('express');
const router = express.Router();

const{
    getSaleCredit,
    getSaleCreditById,
    getSaleCreditByCustomerId,
    getCustomerOutstandingDebt,
    createSaleCreditPayment,
    getSaleCreditPayments,
    getDashboardCustomerCredit,
    getCustomerCreditReportSummary,
    getCustomerCreditsReportDetails
}= require('../Controllers/saleCreditControllers.js');

router.get('/', getSaleCredit);
router.get('/customer/:customerId', getSaleCreditByCustomerId);
router.get('/outstanding/:customerId', getCustomerOutstandingDebt);
router.get('/sale-credit-deadline',getDashboardCustomerCredit);
router.get('/report-details',getCustomerCreditsReportDetails);
router.get('/report-summary',getCustomerCreditsReportDetails);
router.get('/report-summary-total',getCustomerCreditReportSummary);
router.get('/:id', getSaleCreditById);
router.post('/:creditId/payment', createSaleCreditPayment);
router.get('/:creditId/payments', getSaleCreditPayments);

module.exports = router;
