const express = require('express');
const router = express.Router();

const { getAllProducts,
        getProductById,
        createProduct,
        updateProduct,
        deleteProduct,
        restoreProduct,
        getLowStockProducts
 } = require ('../Controllers/productControllers.js')

router.get('/',getAllProducts);
router.get('/low-stock',getLowStockProducts);
router.get('/:id',getProductById);
router.post('/',createProduct);
router.put('/:id',updateProduct);
router.delete('/:id', deleteProduct);
router.post('/:id/restore', restoreProduct);

module.exports = router;
