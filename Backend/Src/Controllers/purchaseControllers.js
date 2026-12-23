const db = require('../Config/db');
const { serverError } = require('../Utils/http.js');
const {
    MAX_AMOUNT_CENTS,
    toCents,
    centsToAmount,
    centsToNumber,
} = require('../Utils/money.js');
const { toIntegerId, isIsoDate, isPaymentType, normalizeRequestId } = require('../Utils/validate.js');
const {
    toQuantityMilli,
    quantityMilliToAmount,
    lineTotalCents,
} = require('../Utils/units.js');

// Converts a stored DECIMAL amount to a JSON number without introducing float
// error in the conversion.
function readMoney(value) {
    const cents = toCents(value);
    return cents === null ? null : centsToNumber(cents);
}

// Validates a half-open date window. `endExclusive` wins when present;
// otherwise `to` is treated as an inclusive day. Returns null when invalid so
// the controller can answer 400 before querying. The filter never wraps the
// column in a function, so the date index is usable.
function buildDateRange(from, to, endExclusive) {
    if (!isIsoDate(from)) return null;
    if (endExclusive !== undefined && endExclusive !== null && endExclusive !== '') {
        if (!isIsoDate(endExclusive)) return null;
        return { clause: 'purchaseDate >= ? AND purchaseDate < ?', params: [from, endExclusive] };
    }
    if (!isIsoDate(to)) return null;
    return { clause: 'purchaseDate >= ? AND purchaseDate < DATE_ADD(?, INTERVAL 1 DAY)', params: [from, to] };
}

// One page of report details is capped; exports page through with this size.
const REPORT_PAGE_MAX = 500;
const REPORT_INVALID_RANGE = 'A valid from date and to date (or endExclusive) are required';

//Create purchase record
const createPurchase = async (req,res)=>{
    const {items,payment,supplierId,requestId,purchaseDate} = req.body || {};
    const normalizedRequestId = normalizeRequestId(requestId);
    let connection = null;

    try{
        if (!normalizedRequestId) {
            return res.status(400).json({ message: 'A valid requestId is required' });
        }
        // There is no walk-in supplier: every purchase names a registered one.
        const supplierKey = toIntegerId(supplierId);
        if (supplierKey === null || supplierKey === 0) {
            return res.status(400).json({ message: 'A registered supplier is required' });
        }
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'At least one purchase item is required' });
        }

        const hasPurchaseDate = purchaseDate !== undefined && purchaseDate !== null && purchaseDate !== '';
        if (hasPurchaseDate && !isIsoDate(purchaseDate)) {
            return res.status(400).json({ message: 'A valid purchase date is required' });
        }

        const paymentType = payment?.purchasePaymentType;
        if (!isPaymentType(paymentType)) {
            return res.status(400).json({ message: 'A valid payment type is required' });
        }
        const paidCents = toCents(payment?.purchasePaymentAmount);
        if (paidCents === null) {
            return res.status(400).json({ message: 'A paid amount is required' });
        }

        // Validate product ids and prices before opening a transaction. Decimal
        // quantities depend on each product's unit, so they are checked under
        // the product-row locks below.
        const requestedItems = [];
        for (const item of items) {
            const productId = toIntegerId(item?.productId);
            const priceCents = toCents(item?.purchasePrice);
            if (productId === null || productId === 0 || priceCents === null) {
                return res.status(400).json({ message: 'Invalid purchase item quantity or price' });
            }
            requestedItems.push({ productId, quantity: item.quantity, priceCents });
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

        const lineItems = [];
        let totalCents = 0;
        for (const item of requestedItems) {
            const [productRows] = await connection.query(
                'SELECT productId, productUnit FROM product WHERE productId = ? FOR UPDATE',
                [item.productId]
            );
            if (productRows.length === 0) {
                await connection.rollback();
                return res.status(400).json({ message: 'Invalid purchase item quantity or price' });
            }

            const quantityMilli = toQuantityMilli(item.quantity, productRows[0].productUnit);
            const lineCents = quantityMilli === null ? null : lineTotalCents(item.priceCents, quantityMilli);
            if (quantityMilli === null || lineCents === null) {
                await connection.rollback();
                return res.status(400).json({ message: 'Invalid purchase item quantity or price' });
            }

            const nextTotal = totalCents + lineCents;
            if (!Number.isSafeInteger(nextTotal) || nextTotal > MAX_AMOUNT_CENTS) {
                await connection.rollback();
                return res.status(400).json({ message: 'Purchase total is too large' });
            }

            totalCents = nextTotal;
            lineItems.push({
                productId: item.productId,
                quantity: quantityMilliToAmount(quantityMilli),
                priceCents: item.priceCents,
            });
        }

        if (paidCents > totalCents) {
            await connection.rollback();
            return res.status(400).json({ message: 'Paid amount cannot exceed the purchase total' });
        }
        if (paymentType !== 'credit' && paidCents !== totalCents) {
            await connection.rollback();
            return res.status(400).json({ message: 'Paid amount must equal the purchase total' });
        }

        // Credit is derived on the server: never trust a client-supplied amount.
        const creditCents = paymentType === 'credit' ? totalCents - paidCents : 0;

        const [purchaseResult] = hasPurchaseDate
            ? await connection.query(
                'INSERT INTO purchase(purchaseDate,purchaseTotalAmount,supplierId,requestId) VALUES (?,?,?,?)',
                [purchaseDate,0,supplierKey,normalizedRequestId]
            )
            : await connection.query(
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
                'INSERT INTO purchase_credit(purchaseCreditAmount, purchaseCreditOriginalAmount, purchaseId, supplierId) VALUES (?,?,?,?)',
                [centsToAmount(creditCents), centsToAmount(totalCents), purchaseId, supplierKey]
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

//Get all purchases. Payment type comes from a scalar subquery so a purchase
// with split payment rows still appears once.
const getAllPurchase = async(req,res)=>{
    try{
        const [rows]= await db.query(
            `SELECT p.purchaseId,
                DATE_FORMAT(p.purchaseDate,'%Y-%m-%d') AS purchaseDate,
                TIME_FORMAT(p.purchaseDate,'%H:%i:%s') AS purchaseTime,
                p.purchaseTotalAmount,
                p.supplierId,
                s.supplierName,
                (SELECT pp.purchasePaymentType FROM purchase_payment pp
                 WHERE pp.purchaseId = p.purchaseId
                 ORDER BY pp.purchasePaymentId ASC LIMIT 1) AS purchasePaymentType
            FROM purchase p
            LEFT JOIN supplier s ON p.supplierId = s.supplierId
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
            `SELECT pi.purchaseItemId, pi.purchasePrice, pi.quantity, pi.ProductId, pi.purchaseId,
                    p.productUnit
             FROM purchase_item pi
             LEFT JOIN product p ON p.productId = pi.ProductId
             WHERE pi.purchaseId = ?
             ORDER BY pi.purchaseItemId ASC`,
            [id]
        );

        const [payment] = await db.query(
            `SELECT purchasePaymentId, purchasePaymentType, purchasePaymentAmount,
                    DATE_FORMAT(purchasePaymentDate, '%Y-%m-%d') AS purchasePaymentDate,
                    TIME_FORMAT(purchasePaymentDate, '%H:%i:%s') AS purchasePaymentTime,
                    purchaseId
             FROM purchase_payment
             WHERE purchaseId = ?
             ORDER BY purchasePaymentId ASC`,
            [id]
        );

        const [creditPayments] = await db.query(
            `SELECT pcp.purchaseCreditPaymentId, pcp.purchaseCreditPaymentAmount,
                    DATE_FORMAT(pcp.purchaseCreditPaymentDate, '%Y-%m-%d') AS paymentDate,
                    TIME_FORMAT(pcp.purchaseCreditPaymentDate, '%H:%i:%s') AS paymentTime,
                    pcp.purchaseCreditId
             FROM purchase_credit_payment pcp
             INNER JOIN purchase_credit pc ON pc.purchaseCreditId = pcp.purchaseCreditId
             WHERE pc.purchaseId = ?
             ORDER BY pcp.purchaseCreditPaymentId ASC`,
            [id]
        );

        res.status(200).json({
            purchase,
            items,
            payment,
            creditPayments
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
             WHERE purchaseDate >= CURDATE()
               AND purchaseDate < DATE_ADD(CURDATE(), INTERVAL 1 DAY)`
        );
        res.status(200).json(result[0]);
    } catch (error) {
        return serverError(res, error, 'purchaseControllers');
    }
};
// purchase report summary
const getPurchaseSummary = async (req, res) => {
    const { from, to, endExclusive } = req.query;
    const range = buildDateRange(from, to, endExclusive);
    if (!range) {
        return res.status(400).json({ message: REPORT_INVALID_RANGE });
    }
    try {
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
    const range = buildDateRange(from, to, endExclusive);
    if (!range) {
        return res.status(400).json({ message: REPORT_INVALID_RANGE });
    }
    const safeLimit = Math.min(Math.max(Math.trunc(Number(limit)) || 10, 1), REPORT_PAGE_MAX);
    const safePage = Math.max(Math.trunc(Number(page)) || 1, 1);
    const offset = (safePage - 1) * safeLimit;
    try {
        const [rows] = await db.query(
            `SELECT p.purchaseId, p.purchaseTotalAmount, p.purchaseDate,
                    (SELECT pp.purchasePaymentType FROM purchase_payment pp
                     WHERE pp.purchaseId = p.purchaseId
                     ORDER BY pp.purchasePaymentId ASC LIMIT 1) AS purchasePaymentType,
                    s.supplierName
             FROM purchase p
             LEFT JOIN supplier s ON s.supplierId = p.supplierId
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
