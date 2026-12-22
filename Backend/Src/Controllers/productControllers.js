const db = require('../Config/db');
const { serverError } = require('../Utils/http.js');
const { toCents, centsToAmount } = require('../Utils/money.js');
const { normalizeText } = require('../Utils/validate.js');
const { isUnit, toQuantityMilli, quantityMilliToAmount } = require('../Utils/units.js');

function readOptionalText(value, maxLength) {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length <= maxLength ? trimmed : null;
}

// Validates the fields that do not depend on the product's unit. Returns null
// on any invalid field so the controller answers one generic 400.
function readProductBase(body) {
    const productName = normalizeText(body?.productName, 120);
    const productType = normalizeText(body?.productType, 100);
    const purchasingCents = toCents(body?.productPurchasingPrice);
    const sellingCents = toCents(body?.productSellingPrice);
    const color = readOptionalText(body?.color, 20);
    const productDescription = readOptionalText(body?.productDescription, 255);

    if (
        !productName ||
        !productType ||
        purchasingCents === null ||
        sellingCents === null ||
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
        productDescription,
    };
}

// Database-ready quantity for the product's unit, or null when the value is
// invalid for that unit.
function readProductQuantity(body, unit) {
    const quantityMilli = toQuantityMilli(body?.productQuantity, unit, { allowZero: true });
    return quantityMilli === null ? null : quantityMilliToAmount(quantityMilli);
}

// Validates and normalizes a complete product payload for a known unit.
function readProductBody(body, unit) {
    const base = readProductBase(body);
    const productQuantity = readProductQuantity(body, unit);
    if (!base || productQuantity === null) return null;
    return { ...base, productUnit: unit, productQuantity };
}

function wantsArchived(req) {
    return String(req.query?.includeArchived || '').toLowerCase() === 'true';
}

// unitLocked is true once any purchase or sale line references the product, so
// the UI can stop offering a unit change that the API would reject.
const PRODUCT_SELECT = `SELECT p.*,
    (EXISTS (SELECT 1 FROM sale_item si WHERE si.ProductId = p.productId)
     OR EXISTS (SELECT 1 FROM purchase_item pi WHERE pi.ProductId = p.productId)) AS unitLocked
    FROM product p`;

function withUnitLock(row) {
    return { ...row, unitLocked: Boolean(row.unitLocked) };
}

// Sales staff may read products but must never receive cost prices. Only the
// sales role is stripped so owner and internal/unit-test calls are unchanged.
function stripPurchasePriceForSales(req, rows) {
    if (req.session?.role !== 'sales') return rows;
    return rows.map((row) => {
        const copy = { ...row };
        delete copy.productPurchasingPrice;
        return copy;
    });
}

//GET all
const getAllProducts = async(req, res)=>{
    try{
        const sql = wantsArchived(req)
            ? `${PRODUCT_SELECT} ORDER BY p.productId ASC`
            : `${PRODUCT_SELECT} WHERE p.isActive = 1 ORDER BY p.productId ASC`;
        const [rows] = await db.query(sql);
        res.status(200).json(stripPurchasePriceForSales(req, rows.map(withUnitLock)));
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
            `${PRODUCT_SELECT} WHERE p.productId = ?`,[id]
        );

        if(rows.length === 0){
            return res.status(404).json({message:'Product not found'});
        }
        res.status(200).json(stripPurchasePriceForSales(req, [withUnitLock(rows[0])])[0]);
    }
    catch(error) {
        return serverError(res, error, 'productControllers');
    }
};

//Create. isActive uses the schema default (1): stock level is not archive state.
const createProduct = async(req,res)=>{
    try{
        const requestedUnit = req.body?.productUnit;
        const unit = requestedUnit === undefined || requestedUnit === null ? 'pec' : requestedUnit;
        if (!isUnit(unit)) {
            return res.status(400).json({
                message: 'A product needs a valid unit: ctn, pec, or mt'
            });
        }

        const fields = readProductBody(req.body, unit);
        if(!fields){
            return res.status(400).json({
                message: 'A product needs a name, type, non-negative prices, and a valid quantity for its unit'
            });
        }

        const [result] = await db.query(
            'INSERT INTO product (productName, productPurchasingPrice, productSellingPrice, color, productType, productUnit, productQuantity, productDescription) VALUES (?,?,?,?,?,?,?,?)',
            [
                fields.productName,
                fields.productPurchasingPrice,
                fields.productSellingPrice,
                fields.color,
                fields.productType,
                fields.productUnit,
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
// A unit change is checked and applied under the same product-row lock as stock
// updates, so a concurrent sale or purchase cannot slip in after the check.
const updateProduct = async(req,res)=>{
    const {id} = req.params;
    const hasRequestedUnit = req.body?.productUnit !== undefined && req.body?.productUnit !== null;
    const requestedUnit = hasRequestedUnit ? req.body.productUnit : null;

    if (hasRequestedUnit && !isUnit(requestedUnit)) {
        return res.status(400).json({
            message: 'A product needs a valid unit: ctn, pec, or mt'
        });
    }

    const base = readProductBase(req.body);
    if (!base) {
        return res.status(400).json({
            message: 'A product needs a name, type, non-negative prices, and a valid quantity for its unit'
        });
    }

    let connection;
    try{
        connection = await db.getConnection();
        await connection.beginTransaction();

        const [rows] = await connection.query(
            `SELECT p.productUnit, p.isActive,
                EXISTS (SELECT 1 FROM sale_item si WHERE si.ProductId = p.productId) AS saleHistory,
                EXISTS (SELECT 1 FROM purchase_item pi WHERE pi.ProductId = p.productId) AS purchaseHistory
                FROM product p
                WHERE p.productId = ?
                FOR UPDATE`,
            [id]
        );

        if (rows.length === 0 || !rows[0].isActive) {
            await connection.rollback();
            return res.status(404).json({message:'Product not found'});
        }

        const currentUnit = rows[0].productUnit;
        const unit = hasRequestedUnit ? requestedUnit : currentUnit;

        if (unit !== currentUnit && (rows[0].saleHistory || rows[0].purchaseHistory)) {
            await connection.rollback();
            return res.status(409).json({
                message: 'Product unit cannot be changed after purchase or sale history exists'
            });
        }

        const productQuantity = readProductQuantity(req.body, unit);
        if (productQuantity === null) {
            await connection.rollback();
            return res.status(400).json({
                message: 'A product needs a name, type, non-negative prices, and a valid quantity for its unit'
            });
        }

        const [result] = await connection.query(
            'UPDATE product SET productName=?, productPurchasingPrice=?, productSellingPrice=?, color=?, productType=?, productUnit=?, productQuantity=?, productDescription=? WHERE productId = ? AND isActive = 1',
            [
                base.productName,
                base.productPurchasingPrice,
                base.productSellingPrice,
                base.color,
                base.productType,
                unit,
                productQuantity,
                base.productDescription,
                id,
            ]
        );

        if(result.affectedRows === 0){
            await connection.rollback();
            return res.status(404).json({message:'Product not found'});
        }

        await connection.commit();
        res.status(200).json({ message: 'Product updated' });
    }
    catch(error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('[productControllers] rollback failed', rollbackError);
            }
        }
        return serverError(res, error, 'productControllers');
    }
    finally {
        if (connection) connection.release();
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
            `SELECT productId, productName, productType, productUnit, productQuantity, productPurchasingPrice, productSellingPrice
            FROM product
            WHERE productQuantity < 10 AND isActive = 1
            ORDER BY productQuantity ASC`
        );
        res.status(200).json(stripPurchasePriceForSales(req, products));
    }
    catch (error) {
        return serverError(res, error, 'productControllers');
    }
};

module.exports = {
    getAllProducts,getProductById,createProduct,updateProduct,deleteProduct,restoreProduct,getLowStockProducts
};
