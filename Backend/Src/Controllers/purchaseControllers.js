const db = require('../Config/db');

function toMoney(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return null;
    return Math.round(num * 100) / 100;
}

function buildDateRange(from, to, endExclusive) {
    if (endExclusive) {
        return { clause: 'purchaseDate >= ? AND purchaseDate < ?', params: [from, endExclusive] };
    }
    return { clause: 'purchaseDate >= ? AND purchaseDate < DATE_ADD(?, INTERVAL 1 DAY)', params: [from, to] };
}

// Exports request the full range in one call; cap high enough to include every row.
const REPORT_EXPORT_MAX_ROWS = 10000;

//Create purchase record
const createPurchase = async (req,res)=>{
    const {items,payment,supplierId,credit, requestId} = req.body || {};
    const connection = await db.getConnection();
    const normalizedRequestId = typeof requestId === 'string' ? requestId.trim() : '';

    try{
        if (!normalizedRequestId) {
            return res.status(400).json({ message: 'requestId is required' });
        }
        if (!supplierId) {
            return res.status(400).json({ message: 'supplierId is required' });
        }
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'At least one purchase item is required' });
        }

        await connection.beginTransaction();

        const [existingPurchases] = await connection.query(
            'SELECT purchaseId, purchaseTotalAmount FROM purchase WHERE requestId = ? LIMIT 1 FOR UPDATE',
            [normalizedRequestId]
        );
        if (existingPurchases.length > 0) {
            await connection.commit();
            return res.status(200).json({
                message: 'Purchase already recorded',
                purchaseId: existingPurchases[0].purchaseId,
                purchaseTotalAmount: toMoney(existingPurchases[0].purchaseTotalAmount),
                requestId: normalizedRequestId,
                idempotent: true,
            });
        }

        const [purchaseResult] = await connection.query(
            'INSERT INTO purchase(purchaseTotalAmount,supplierId,requestId) VALUES (?,?,?)',
            [0,supplierId,normalizedRequestId]
        );

        const purchaseId = purchaseResult.insertId;

        let totalAmount = 0;

        for(const item of items ){
            const quantity = Number(item.quantity);
            const purchasePrice = toMoney(item.purchasePrice);
            if (!Number.isInteger(quantity) || quantity <= 0 || purchasePrice === null || purchasePrice < 0) {
                await connection.rollback();
                return res.status(400).json({ message: 'Invalid purchase item quantity or price' });
            }
            const itemTotal = toMoney(purchasePrice * quantity);
            totalAmount = toMoney(totalAmount + itemTotal);

            await connection.query(
                'INSERT INTO purchase_item(purchasePrice, quantity,productId,purchaseId) VALUES(?,?,?,?)',
                [purchasePrice,quantity,item.productId, purchaseId]
            );

            await connection.query(
                'UPDATE product SET productQuantity = productQuantity + ?, isActive = 1 WHERE productId = ?',
                [quantity, item.productId]
            );

        }
        await connection.query(
            'UPDATE purchase SET purchaseTotalAmount =? WHERE purchaseId =?',
            [totalAmount,purchaseId]
        );

        await connection.query(
            'INSERT INTO purchase_payment(purchasePaymentType,purchasePaymentAmount,purchaseId) VALUES (?,?,?)',
            [payment?.purchasePaymentType, toMoney(payment?.purchasePaymentAmount) ?? 0, purchaseId]
        );

        //insert Purchase Credit
        if (payment?.purchasePaymentType === 'credit') {
            await connection.query(
                'INSERT INTO purchase_credit(purchaseCreditAmount, purchaseCreditDueDate, purchaseId, supplierId) VALUES (?,?,?,?)',
                [toMoney(credit?.purchaseCreditAmount) ?? toMoney(totalAmount - (toMoney(payment?.purchasePaymentAmount) ?? 0)), credit?.purchaseCreditDueDate, purchaseId, supplierId]
            );
        }

        await connection.commit();
        res.status(201).json({message:"Purchase have been recorded successfully",purchaseId, purchaseTotalAmount: totalAmount, requestId: normalizedRequestId, idempotent: false})
    }catch(error){
        try { await connection.rollback(); } catch (_) {}
        if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062) && normalizedRequestId) {
            try {
                const [rows] = await db.query('SELECT purchaseId, purchaseTotalAmount FROM purchase WHERE requestId = ? LIMIT 1', [normalizedRequestId]);
                if (rows.length > 0) {
                    return res.status(200).json({
                        message: 'Purchase already recorded',
                        purchaseId: rows[0].purchaseId,
                        purchaseTotalAmount: toMoney(rows[0].purchaseTotalAmount),
                        requestId: normalizedRequestId,
                        idempotent: true,
                    });
                }
            } catch (_) {}
        }
        res.status(500).json({message:"Purchase failed",error:error.message});
    }finally{
        connection.release();
    }
};

//Get all purchase
const getAllPurchase = async(req,res)=>{
    try{
        const [rows]= await db.query(
            `SELECT p.purchaseId ,
                DATE_FORMAT(p.purchaseDate,'%Y-%m-%d') AS purchaseDate,
                TIME_FORMAT(p.purchaseDate,'%H:%i:%s') AS purchaseTime,
                p.purchaseTotalAmount, 
                p.supplierId,
                pp.purchasePaymentType
            FROM purchase p
            LEFT JOIN purchase_payment pp on p.purchaseId = pp.purchaseId`
        );
        res.status(200).json(rows);
    }catch(error){
        res.status(500).json({message:'Server error.',error:error.message});
    }
};

//Get purchase id including items and payments
const getPurchaseById = async (req,res)=>{
    const {id} = req.params;

    try{
        const [purchase] = await db.query(
            `SELECT purchaseId ,
                DATE_FORMAT(purchaseDate,'%Y-%m-%d') AS purchaseDate,
                TIME_FORMAT(purchaseDate,'%H:%i:%s') AS purchaseTime,
                purchaseTotalAmount, 
                supplierId 
            from purchase WHERE purchaseId = ? `,[id]
        );

        if(purchase.length === 0){
            return res.status(404).json({message:'Purchase not found.'});
        }

        const [items] = await db.query(
            'SELECT * FROM purchase_item WHERE purchaseId =?',[id]
        );

        const [payment] = await db.query(
            'SELECT * FROM purchase_payment WHERE purchaseId = ?', [id]
        );

        res.status(200).json({
            purchase,
            items,
            payment
        });
    }catch(error){
        res.status(500).json({message:'Server error.',error:error.message})
    }
};

//today's total purchase 
const getDashboardPurchaseTotal = async (req, res) => {
    try {
        const [result] = await db.query(
            `SELECT COALESCE(SUM(purchaseTotalAmount), 0) AS todaysPurchaseTotal
             FROM purchase
             WHERE DATE(purchaseDate) = CURDATE()`
        );
        res.status(200).json(result[0]);
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};
// purchase report summary
const getPurchaseSummary = async (req, res) => {
    const { from, to, endExclusive } = req.query;
    try {
        const range = buildDateRange(from, to, endExclusive);
        const [result] = await db.query(
            `SELECT COALESCE(SUM(purchaseTotalAmount), 0) AS totalAmount,
                    COUNT(*) AS totalCount
             FROM purchase
             WHERE ${range.clause}`,
            range.params
        );
        res.status(200).json(result[0]);
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

//purchase report detail
const getPurchaseDetails = async (req, res) => {
    const { from, to, endExclusive, page = 1, limit = 10 } = req.query;
    const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), REPORT_EXPORT_MAX_ROWS);
    const safePage = Math.max(Number(page) || 1, 1);
    const offset = (safePage - 1) * safeLimit;
    try {
        const range = buildDateRange(from, to, endExclusive);
        const [rows] = await db.query(
            `SELECT p.purchaseId, p.purchaseTotalAmount, p.purchaseDate, pp.purchasePaymentType, s.supplierName
             FROM purchase p
             LEFT JOIN purchase_payment pp on p.purchaseId = pp.purchaseId
             LEFT JOIN supplier s on s.supplierId = p.supplierId
             WHERE ${range.clause}
             ORDER BY purchaseDate DESC
             LIMIT ? OFFSET ?
             `,
            [...range.params, safeLimit, offset]
        );
        const [countResult] = await db.query(
            `SELECT COUNT(*) AS totalRows
             FROM purchase p
             WHERE ${range.clause}`,
            range.params
        );
        res.status(200).json({
            rows,
            totalRows: countResult[0].totalRows,
            totalPages: Math.ceil(countResult[0].totalRows / safeLimit),
            currentPage: safePage
        });
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

module.exports = {
    createPurchase,getAllPurchase,getPurchaseById,getDashboardPurchaseTotal,getPurchaseSummary,getPurchaseDetails
};
