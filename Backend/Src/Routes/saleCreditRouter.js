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
const { requireRole } = require('../Middleware/auth.js');

const ownerOnly = requireRole('owner');

router.get('/', getSaleCredit);
router.get('/customer/:customerId', getSaleCreditByCustomerId);
router.get('/outstanding/:customerId', getCustomerOutstandingDebt);
router.get('/sale-credit-deadline',getDashboardCustomerCredit);
router.get('/report-details', ownerOnly, getCustomerCreditsReportDetails);
router.get('/report-summary', ownerOnly, getCustomerCreditReportSummary);
router.get('/report-summary-total', ownerOnly, getCustomerCreditReportSummary);
router.get('/:id', getSaleCreditById);
router.post('/:creditId/payment', ownerOnly, createSaleCreditPayment);
router.get('/:creditId/payments', getSaleCreditPayments);

module.exports = router;
