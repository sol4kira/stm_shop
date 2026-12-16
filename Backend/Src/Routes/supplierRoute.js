const express = require('express');
const router = express.Router();

const { getAllSuppliers,
        getSupplierById,
        getSupplierByName,
        createSupplier,
        updateSupplier,
        deleteSupplier,
        restoreSupplier
}= require('../Controllers/supplierControllers.js')

router.get('/',getAllSuppliers);
router.get('/name/:name',getSupplierByName);
router.get('/:id',getSupplierById);
router.post('/',createSupplier);
router.put('/:id',updateSupplier);
router.delete('/:id',deleteSupplier);
router.post('/:id/restore',restoreSupplier);

module.exports = router;
