const db = require('../Config/db');
const { serverError } = require('../Utils/http.js');
const {
    MAX_AMOUNT_CENTS,
    toCents,
    centsToAmount,
    centsToNumber,
} = require('../Utils/money.js');
const { toIntegerId, isPositiveInteger, isIsoDate, isPaymentType } = require('../Utils/validate.js');

// Converts a stored DECIMAL amount to a JSON number without introducing float
// error in the conversion.
function readMoney(value) {
    const cents = toCents(value);
    return cents === null ? null : centsToNumber(cents);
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
    const normalizedRequestId = typeof requestId === 'string' ? requestId.trim() : '';
    let connection = null;

    try{
        if (!normalizedRequestId) {
            return res.status(400).json({ message: 'requestId is required' });
        }
        // There is no walk-in supplier: every purchase names a registered one.
        const supplierKey = toIntegerId(supplierId);
        if (supplierKey === null || supplierKey === 0) {
            return res.status(400).json({ message: 'A registered supplier is required' });
        }
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'At least one purchase item is required' });
        }

        const paymentType = payment?.purchasePaymentType;
        if (!isPaymentType(paymentType)) {
            return res.status(400).json({ message: 'A valid payment type is required' });
        }

        // Price the basket in cents before touching the database, so an invalid
        // line rejects the whole request without opening a transaction.
        const lineItems = [];
        let totalCents = 0;
        for (const item of items) {
            const quantity = Number(item.quantity);
            const priceCents = toCents(item.purchasePrice);
            if (!isPositiveInteger(quantity) || priceCents === null) {
                return res.status(400).json({ message: 'Invalid purchase item quantity or price' });
            }
            const lineCents = priceCents * quantity;
            if (!Number.isSafeInteger(lineCents)) {
                return res.status(400).json({ message: 'Purchase total is too large' });
            }
            totalCents += lineCents;
            lineItems.push({ productId: item.productId, quantity, priceCents });
        }
        if (totalCents > MAX_AMOUNT_CENTS) {
            return res.status(400).json({ message: 'Purchase total is too large' });
        }

        const paidCents = toCents(payment?.purchasePaymentAmount);
        if (paidCents === null) {
            return res.status(400).json({ message: 'A paid amount is required' });
        }
        if (paidCents > totalCents) {
            return res.status(400).json({ message: 'Paid amount cannot exceed the purchase total' });
        }
        if (paymentType !== 'credit' && paidCents !== totalCents) {
            return res.status(400).json({ message: 'Paid amount must equal the purchase total' });
        }

        // Credit is derived on the server: never trust a client-supplied amount.
        let creditCents = 0;
        if (paymentType === 'credit') {
            if (!isIsoDate(credit?.purchaseCreditDueDate)) {
                return res.status(400).json({ message: 'A credit purchase needs a due date' });
            }
            creditCents = totalCents - paidCents;
        }

        connection = await db.getConnection();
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
                purchaseTotalAmount: readMoney(existingPurchases[0].purchaseTotalAmount),
                requestId: normalizedRequestId,
                idempotent: true,
            });
        }

        const [purchaseResult] = await connection.query(
            'INSERT INTO purchase(purchaseTotalAmount,supplierId,requestId) VALUES (?,?,?)',
            [0,supplierKey,normalizedRequestId]
        );

        const purchaseId = purchaseResult.insertId;

        for(const line of lineItems ){
            await connection.query(
                'INSERT INTO purchase_item(purchasePrice, quantity,productId,purchaseId) VALUES(?,?,?,?)',
                [centsToAmount(line.priceCents),line.quantity,line.productId, purchaseId]
            );

            await connection.query(
                'UPDATE product SET productQuantity = productQuantity + ? WHERE productId = ?',
                [line.quantity, line.productId]
            );
        }
        await connection.query(
            'UPDATE purchase SET purchaseTotalAmount =? WHERE purchaseId =?',
            [centsToAmount(totalCents),purchaseId]
        );

        await connection.query(
            'INSERT INTO purchase_payment(purchasePaymentType,purchasePaymentAmount,purchaseId) VALUES (?,?,?)',
            [paymentType, centsToAmount(paidCents), purchaseId]
        );

        // A credit row only exists when money is actually owed.
        if (paymentType === 'credit' && creditCents > 0) {
            await connection.query(
                'INSERT INTO purchase_credit(purchaseCreditAmount, purchaseCreditOriginalAmount, purchaseCreditDueDate, purchaseId, supplierId) VALUES (?,?,?,?,?)',
                [centsToAmount(creditCents), centsToAmount(totalCents), credit.purchaseCreditDueDate, purchaseId, supplierKey]
            );
        }

        await connection.commit();
        res.status(201).json({message:"Purchase have been recorded successfully",purchaseId, purchaseTotalAmount: centsToNumber(totalCents), purchaseCreditAmount: centsToNumber(creditCents), requestId: normalizedRequestId, idempotent: false})
    }catch(error){
        if (connection) {
            try { await connection.rollback(); } catch (_) {}
        }
        if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062) && normalizedRequestId) {
            try {
                const [rows] = await db.query('SELECT purchaseId, purchaseTotalAmount FROM purchase WHERE requestId = ? LIMIT 1', [normalizedRequestId]);
                if (rows.length > 0) {
                    return res.status(200).json({
                        message: 'Purchase already recorded',
                        purchaseId: rows[0].purchaseId,
                        purchaseTotalAmount: readMoney(rows[0].purchaseTotalAmount),
                        requestId: normalizedRequestId,
                        idempotent: true,
                    });
                }
            } catch (_) {}
        }
        return serverError(res, error, 'purchaseControllers');
    }finally{
        if (connection) connection.release();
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
                s.supplierName,
                pp.purchasePaymentType
            FROM purchase p
            LEFT JOIN supplier s ON p.supplierId = s.supplierId
            LEFT JOIN purchase_payment pp on p.purchaseId = pp.purchaseId
            ORDER BY p.purchaseId DESC`
        );
        res.status(200).json(rows);
    }catch(error){
        return serverError(res, error, 'purchaseControllers');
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
        return serverError(res, error, 'purchaseControllers');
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
        return serverError(res, error, 'purchaseControllers');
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
        return serverError(res, error, 'purchaseControllers');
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
        return serverError(res, error, 'purchaseControllers');
    }
};

module.exports = {
    createPurchase,getAllPurchase,getPurchaseById,getDashboardPurchaseTotal,getPurchaseSummary,getPurchaseDetails
};
