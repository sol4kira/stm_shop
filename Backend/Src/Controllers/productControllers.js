const db = require('../Config/db');
const { serverError } = require('../Utils/http.js');
const { toCents, centsToAmount } = require('../Utils/money.js');
const { normalizeText, toNonNegativeInteger } = require('../Utils/validate.js');

function readOptionalText(value, maxLength) {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length <= maxLength ? trimmed : null;
}

// Validates and normalizes a product payload. Returns null on any invalid field
// so the controller answers one generic 400 before touching the database.
function readProductBody(body) {
    const productName = normalizeText(body?.productName, 120);
    const productType = normalizeText(body?.productType, 100);
    const purchasingCents = toCents(body?.productPurchasingPrice);
    const sellingCents = toCents(body?.productSellingPrice);
    const productQuantity = toNonNegativeInteger(body?.productQuantity);
    const color = readOptionalText(body?.color, 20);
    const productDescription = readOptionalText(body?.productDescription, 255);

    if (
        !productName ||
        !productType ||
        purchasingCents === null ||
        sellingCents === null ||
        productQuantity === null ||
        color === null ||
        productDescription === null
    ) {
        return null;
    }

    return {
        productName,
        productPurchasingPrice: centsToAmount(purchasingCents),
        productSellingPrice: centsToAmount(sellingCents),
        color,
        productType,
        productQuantity,
        productDescription,
    };
}

function wantsArchived(req) {
    return String(req.query?.includeArchived || '').toLowerCase() === 'true';
}

//GET all
const getAllProducts = async(req, res)=>{
    try{
        const sql = wantsArchived(req)
            ? 'SELECT * FROM product ORDER BY productId ASC'
            : 'SELECT * FROM product WHERE isActive = 1 ORDER BY productId ASC';
        const [rows] = await db.query(sql);
        res.status(200).json(rows);
    }
    catch(error) {
        return serverError(res, error, 'productControllers');
    }
};

//GET one by id
const getProductById = async (req,res)=>{
    try{
        const {id} = req.params;
        const [rows] = await db.query(
            'SELECT * FROM product WHERE productId = ?',[id]
        );

        if(rows.length === 0){
            return res.status(404).json({message:'Product not found'});
        }
        res.status(200).json(rows[0]);
    }
    catch(error) {
        return serverError(res, error, 'productControllers');
    }
};

//Create. isActive uses the schema default (1): stock level is not archive state.
const createProduct = async(req,res)=>{
    try{
        const fields = readProductBody(req.body);
        if(!fields){
            return res.status(400).json({
                message: 'A product needs a name, type, non-negative prices, and a whole-number quantity'
            });
        }

        const [result] = await db.query(
            'INSERT INTO product (productName, productPurchasingPrice, productSellingPrice, color, productType, productQuantity, productDescription) VALUES (?,?,?,?,?,?,?)',
            [
                fields.productName,
                fields.productPurchasingPrice,
                fields.productSellingPrice,
                fields.color,
                fields.productType,
                fields.productQuantity,
                fields.productDescription,
            ]
        );

        res.status(201).json({
            message: 'Product created',
            productId: result.insertId,
            product_id: result.insertId,
        });
    }
    catch(error) {
        return serverError(res, error, 'productControllers');
    }
};

//Update. Archived products must be restored before they can be edited.
const updateProduct = async(req,res)=>{
    try{
        const {id} = req.params;
        const fields = readProductBody(req.body);
        if(!fields){
            return res.status(400).json({
                message: 'A product needs a name, type, non-negative prices, and a whole-number quantity'
            });
        }

        const [result] = await db.query(
            'UPDATE product SET productName=?, productPurchasingPrice=?, productSellingPrice=?, color=?, productType=?, productQuantity=?, productDescription=? WHERE productId = ? AND isActive = 1',
            [
                fields.productName,
                fields.productPurchasingPrice,
                fields.productSellingPrice,
                fields.color,
                fields.productType,
                fields.productQuantity,
                fields.productDescription,
                id,
            ]
        );

        if(result.affectedRows === 0){
            return res.status(404).json({message:'Product not found'});
        }

        res.status(200).json({ message: 'Product updated' });
    }
    catch(error) {
        return serverError(res, error, 'productControllers');
    }
};

//Archive (soft delete): rows are kept so historical sale/purchase items resolve.
const deleteProduct = async(req,res)=>{
    try{
        const {id} = req.params;
        const [result] = await db.query(
            'UPDATE product SET isActive = 0 WHERE productId = ? AND isActive = 1',
            [id]
        );

        if(result.affectedRows === 0){
            return res.status(404).json({message:'Product not found'});
        }
        res.status(200).json({message:'Product archived'});
    }
    catch(error) {
        return serverError(res, error, 'productControllers');
    }
};

//Restore an archived product
const restoreProduct = async(req,res)=>{
    try{
        const {id} = req.params;
        const [result] = await db.query(
            'UPDATE product SET isActive = 1 WHERE productId = ? AND isActive = 0',
            [id]
        );

        if(result.affectedRows === 0){
            return res.status(404).json({message:'Product not found'});
        }
        res.status(200).json({message:'Product restored'});
    }
    catch(error) {
        return serverError(res, error, 'productControllers');
    }
};

//low stock (active products only)
const getLowStockProducts = async (req, res) => {
    try {
        const [products] = await db.query(
            `SELECT productId, productName, productType, productQuantity, productPurchasingPrice, productSellingPrice
            FROM product
            WHERE productQuantity < 10 AND isActive = 1
            ORDER BY productQuantity ASC`
        );
        res.status(200).json(products);
    }
    catch (error) {
        return serverError(res, error, 'productControllers');
    }
};

module.exports = {
    getAllProducts,getProductById,createProduct,updateProduct,deleteProduct,restoreProduct,getLowStockProducts
};
