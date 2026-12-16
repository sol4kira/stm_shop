const express = require('express');
const router = express.Router();

const { getCustomer,
        getCustomerById,
        getCustomerByName,
        createCustomer,
        updateCustomer,
        deleteCustomer,
        restoreCustomer
 } = require ('../Controllers/customerControllers.js')

router.get('/',getCustomer);
router.get('/name/:name',getCustomerByName);
router.get('/:id',getCustomerById);
router.post('/',createCustomer);
router.put('/:id',updateCustomer);
router.delete('/:id',deleteCustomer);
router.post('/:id/restore',restoreCustomer);

module.exports = router;
