const express = require('express');
const router = express.Router();

const {
    createSale,
    getAllSale,
    getSaleById,
    getDashboardSalesTotal,
    getSalesSummary,
    getSalesDetails
}= require('../Controllers/salesControllers.js');
const { requireRole } = require('../Middleware/auth.js');

const ownerOnly = requireRole('owner');

router.post('/',createSale);
router.get('/',getAllSale);
router.get('/todays-sales-total',getDashboardSalesTotal);
router.get('/report-summary',ownerOnly,getSalesSummary);
router.get('/report-details',ownerOnly,getSalesDetails);
router.get('/:id',getSaleById);

module.exports = router;