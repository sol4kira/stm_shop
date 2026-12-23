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
const { getMaxCustomerDebt } = require('../Utils/settings.js');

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
        return { clause: 'saleDate >= ? AND saleDate < ?', params: [from, endExclusive] };
    }
    if (!isIsoDate(to)) return null;
    return { clause: 'saleDate >= ? AND saleDate < DATE_ADD(?, INTERVAL 1 DAY)', params: [from, to] };
}

// One page of report details is capped; exports page through with this size.
const REPORT_PAGE_MAX = 500;
const REPORT_INVALID_RANGE = 'A valid from date and to date (or endExclusive) are required';

//create sale records
const createSale = async(req,res)=>{
    const {customerId, items, payment, requestId} = req.body || {};
    const normalizedRequestId = normalizeRequestId(requestId);
    let connection = null;

    try{
        if (!normalizedRequestId) {
            return res.status(400).json({ message: 'A valid requestId is required' });
        }
        const customerKey = toIntegerId(customerId);
        if (customerKey === null) {
            return res.status(400).json({ message: 'customerId is required' });
        }
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'At least one sale item is required' });
        }

        const paymentType = payment?.salePaymentType;
        if (!isPaymentType(paymentType)) {
            return res.status(400).json({ message: 'A valid payment type is required' });
        }
        if (paymentType === 'credit' && customerKey === 0) {
            return res.status(400).json({ message: 'A walk-in customer cannot buy on credit' });
        }

        const paidCents = toCents(payment?.salePaymentAmount);
        if (paidCents === null) {
            return res.status(400).json({ message: 'A paid amount is required' });
        }

        // Validate product ids and prices before opening a transaction. Decimal
        // quantities depend on each product's unit, so they are checked under
        // the product-row locks below.
        const requestedItems = [];
        for (const item of items) {
            const productId = toIntegerId(item?.productId);
            const priceCents = toCents(item?.salePrice);
            if (productId === null || productId === 0 || priceCents === null) {
                return res.status(400).json({ message: 'Invalid sale item quantity or price' });
            }
            requestedItems.push({ productId, quantity: item.quantity, priceCents });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        const [existingSales] = await connection.query(
            'SELECT saleId, saleTotalAmount FROM sale WHERE requestId = ? LIMIT 1 FOR UPDATE',
            [normalizedRequestId]
        );
        if (existingSales.length > 0) {
            await connection.commit();
            return res.status(200).json({
                message: 'Sale already recorded',
                saleId: existingSales[0].saleId,
                saleTotalAmount: readMoney(existingSales[0].saleTotalAmount),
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
                return res.status(400).json({ message: 'Invalid sale item quantity or price' });
            }

            const quantityMilli = toQuantityMilli(item.quantity, productRows[0].productUnit);
            const lineCents = quantityMilli === null ? null : lineTotalCents(item.priceCents, quantityMilli);
            if (quantityMilli === null || lineCents === null) {
                await connection.rollback();
                return res.status(400).json({ message: 'Invalid sale item quantity or price' });
            }

            const nextTotal = totalCents + lineCents;
            if (!Number.isSafeInteger(nextTotal) || nextTotal > MAX_AMOUNT_CENTS) {
                await connection.rollback();
                return res.status(400).json({ message: 'Sale total is too large' });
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
            return res.status(400).json({ message: 'Paid amount cannot exceed the sale total' });
        }
        if (paymentType !== 'credit' && paidCents !== totalCents) {
            await connection.rollback();
            return res.status(400).json({ message: 'Paid amount must equal the sale total' });
        }

        // Credit is derived on the server: never trust a client-supplied amount.
        const creditCents = paymentType === 'credit' ? totalCents - paidCents : 0;

        // A customer already over the shop's debt limit cannot take on more
        // credit, even with a partial down payment. Cash/mobile sales and
        // fully-paid credit sales are never blocked.
        if (creditCents > 0 && customerKey > 0) {
            const maxCustomerDebt = await getMaxCustomerDebt(connection);
            const [debtRows] = await connection.query(
                `SELECT COALESCE(SUM(saleCreditAmount), 0) AS outstandingDebt
                   FROM sale_credit
                  WHERE customerId = ? AND saleCreditAmount > 0`,
                [customerKey]
            );
            const outstandingDebt = Number(debtRows?.[0]?.outstandingDebt) || 0;
            if (outstandingDebt > maxCustomerDebt) {
                await connection.rollback();
                return res.status(409).json({
                    message: 'Customer outstanding debt exceeds the limit. Collect a payment first.',
                });
            }
        }

        const [saleResult] = await connection.query(
            'INSERT INTO sale (saleTotalAmount,customerId,requestId) VALUES (?,?,?)',
            [0, customerKey, normalizedRequestId]
        );

        const saleId = saleResult.insertId;

        for(const line of lineItems){
            const [stockResult] = await connection.query(
                `UPDATE product
                 SET productQuantity = productQuantity - ?
                 WHERE productId = ?
                   AND productQuantity >= ?`,
                [line.quantity, line.productId, line.quantity]
            );

            if (!stockResult || stockResult.affectedRows !== 1) {
                await connection.rollback();
                return res.status(409).json({ message: `Insufficient stock for product ${line.productId}` });
            }

            await connection.query(
                'INSERT INTO sale_item(salePrice,quantity,productId,saleId) VALUES (?,?,?,?)',
                [centsToAmount(line.priceCents), line.quantity, line.productId, saleId]
            );
        }

        await connection.query(
            'UPDATE sale SET saleTotalAmount = ? WHERE saleId = ?',[centsToAmount(totalCents),saleId]
        );
        await connection.query(
            'INSERT INTO sale_payment(salePaymentType,salePaymentAmount,saleId) VALUES(?,?,?)',
            [paymentType,centsToAmount(paidCents),saleId]
        );
        // A credit row only exists when money is actually owed.
        if (paymentType === 'credit' && creditCents > 0) {
            await connection.query(
            'INSERT INTO sale_credit(saleCreditAmount, saleCreditOriginalAmount, saleId, customerId) VALUES (?,?,?,?)',
            [centsToAmount(creditCents), centsToAmount(totalCents), saleId, customerKey]
        );
        }
        await connection.commit();
        res.status(201).json({message:"Sale have been recorded successfully",saleId, saleTotalAmount: centsToNumber(totalCents), saleCreditAmount: centsToNumber(creditCents), requestId: normalizedRequestId, idempotent: false})
    }catch(error){
        if (connection) {
            try { await connection.rollback(); } catch (_) {}
        }
        if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062) && normalizedRequestId) {
            try {
                const [rows] = await db.query('SELECT saleId, saleTotalAmount FROM sale WHERE requestId = ? LIMIT 1', [normalizedRequestId]);
                if (rows.length > 0) {
                    return res.status(200).json({
                        message: 'Sale already recorded',
                        saleId: rows[0].saleId,
                        saleTotalAmount: readMoney(rows[0].saleTotalAmount),
                        requestId: normalizedRequestId,
                        idempotent: true,
                    });
                }
            } catch (_) {}
        }
        return serverError(res, error, 'salesControllers');
    }finally{
        if (connection) connection.release();
    }
};

//Get all sales. Payment type comes from a scalar subquery so a sale with
// split payment rows still appears once.
const getAllSale = async(req,res)=>{
    try{
        const [rows] = await db.query(
            `SELECT s.saleId,
                DATE_FORMAT(s.saleDate,'%Y-%m-%d') AS saleDate,
                TIME_FORMAT(s.saleDate,'%H:%i:%s') AS saleTime,
                s.saleTotalAmount,
                s.customerId,
                c.customerName,
                (SELECT sp.salePaymentType FROM sale_payment sp
                 WHERE sp.saleId = s.saleId
                 ORDER BY sp.salePaymentId ASC LIMIT 1) AS salePaymentType,
                (SELECT COALESCE(SUM(sp.salePaymentAmount), 0) FROM sale_payment sp
                 WHERE sp.saleId = s.saleId) AS salePaidAmount,
                (SELECT sc.saleCreditAmount FROM sale_credit sc
                 WHERE sc.saleId = s.saleId
                 ORDER BY sc.saleCreditId DESC LIMIT 1) AS saleCreditRemaining
            FROM sale s
            LEFT JOIN customer c ON s.customerId = c.customerId
            ORDER BY s.saleId DESC`
        );

    res.status(200).json(rows);
    }catch(error){
        return serverError(res, error, 'salesControllers');
    }
};

//Get sale by id including items and payments
const getSaleById = async (req,res)=>{
    const {id} = req.params;

    try{
        const [sales] = await db.query(
            `SELECT saleId,
                DATE_FORMAT(saleDate,'%Y-%m-%d') AS saleDate,
                TIME_FORMAT(saleDate,'%H:%i:%s') AS saleTime,
                saleTotalAmount, 
                customerId  
            from sale WHERE saleId = ? `,[id]
        );

        if(sales.length === 0){
            return res.status(404).json({message:'Sales not found.'});
        }

        const [items] = await db.query(
            `SELECT si.saleItemId, si.salePrice, si.quantity, si.ProductId, si.saleId,
                    p.productUnit
             FROM sale_item si
             LEFT JOIN product p ON p.productId = si.ProductId
             WHERE si.saleId = ?
             ORDER BY si.saleItemId ASC`,
            [id]
        );

        const [payment] = await db.query(
            `SELECT salePaymentId, salePaymentType, salePaymentAmount,
                    DATE_FORMAT(salePaymentDate, '%Y-%m-%d') AS salePaymentDate,
                    TIME_FORMAT(salePaymentDate, '%H:%i:%s') AS salePaymentTime,
                    saleId
             FROM sale_payment
             WHERE saleId = ?
             ORDER BY salePaymentId ASC`,
            [id]
        );

        const [creditPayments] = await db.query(
            `SELECT scp.saleCreditPaymentId, scp.saleCreditPaymentAmount,
                    DATE_FORMAT(scp.saleCreditPaymentDate, '%Y-%m-%d') AS paymentDate,
                    TIME_FORMAT(scp.saleCreditPaymentDate, '%H:%i:%s') AS paymentTime,
                    scp.saleCreditId
             FROM sale_credit_payment scp
             INNER JOIN sale_credit sc ON sc.saleCreditId = scp.saleCreditId
             WHERE sc.saleId = ?
             ORDER BY scp.saleCreditPaymentId ASC`,
            [id]
        );

        res.status(200).json({
            sales,
            items,
            payment,
            creditPayments
        });
    }catch(error){
        return serverError(res, error, 'salesControllers');
    }
};

//today's total sale
const getDashboardSalesTotal = async (req, res) => {
    try {
        const [result] = await db.query(
            `SELECT COALESCE(SUM(saleTotalAmount), 0) AS todaysSalesTotal
            FROM sale
            WHERE saleDate >= CURDATE()
              AND saleDate < DATE_ADD(CURDATE(), INTERVAL 1 DAY)`
        );
        res.status(200).json(result[0]);
    } catch (error) {
        return serverError(res, error, 'salesControllers');
    }
};

// Sales report summary
const getSalesSummary = async (req, res) => {
    const { from, to, endExclusive } = req.query;
    const range = buildDateRange(from, to, endExclusive);
    if (!range) {
        return res.status(400).json({ message: REPORT_INVALID_RANGE });
    }
    try {
        const [result] = await db.query(
            `SELECT COALESCE(SUM(saleTotalAmount), 0) AS totalAmount,
                    COUNT(*) AS totalCount
             FROM sale
             WHERE ${range.clause}`,
            range.params
        );
        res.status(200).json(result[0]);
    } catch (error) {
        return serverError(res, error, 'salesControllers');
    }
};

//Sales report detail
const getSalesDetails = async (req, res) => {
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
            `SELECT s.saleId, s.saleTotalAmount, s.saleDate,
                    (SELECT ss.salePaymentType FROM sale_payment ss
                     WHERE ss.saleId = s.saleId
                     ORDER BY ss.salePaymentId ASC LIMIT 1) AS salePaymentType,
                    (SELECT COALESCE(SUM(sp.salePaymentAmount), 0) FROM sale_payment sp
                     WHERE sp.saleId = s.saleId) AS salePaidAmount,
                    (SELECT sc.saleCreditAmount FROM sale_credit sc
                     WHERE sc.saleId = s.saleId
                     ORDER BY sc.saleCreditId DESC LIMIT 1) AS saleCreditRemaining,
                    c.customerName
             FROM sale s
             LEFT JOIN customer AS c ON s.customerId = c.customerId
             WHERE ${range.clause}
             ORDER BY saleDate DESC
             LIMIT ? OFFSET ?
             `,
            [...range.params, safeLimit, offset]
        );
        const [countResult] = await db.query(
            `SELECT COUNT(*) AS totalRows
             FROM sale s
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
        return serverError(res, error, 'salesControllers');
    }
};

module.exports = {
    createSale,getAllSale,getSaleById,getDashboardSalesTotal,getSalesDetails,getSalesSummary
};
