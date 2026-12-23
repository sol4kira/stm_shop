const db =require('../Config/db');
const { serverError } = require('../Utils/http.js');
const { toCents, centsToAmount, centsToNumber } = require('../Utils/money.js');
const { normalizeRequestId } = require('../Utils/validate.js');

function parsePagination(query, { defaultLimit = 10, maxLimit = 100 } = {}) {
    const rawPage = Number(query?.page);
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const rawLimit = Number(query?.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0
        ? Math.min(rawLimit, maxLimit)
        : defaultLimit;
    return { page, limit, offset: (page - 1) * limit };
}


function readMoney(value) {
    const cents = toCents(value);
    return cents === null ? null : centsToNumber(cents);
}

//Get all Purchase Credit
const  getPurchaseCredit = async(req,res)=>{

    try{
        const [rows] = await db.query(
            `SELECT pc.purchaseCreditId,
                pc.purchaseCreditAmount,
                pc.purchaseCreditOriginalAmount,
                (pc.purchaseCreditOriginalAmount - pc.purchaseCreditAmount) AS purchaseCreditPaidAmount,
                DATE_FORMAT(p.purchaseDate, '%Y-%m-%d') AS purchaseDate,
                DATE_FORMAT(MAX(pcp.purchaseCreditPaymentDate), '%Y-%m-%d') AS lastPaymentDate,
                pc.purchaseId,
                pc.supplierId
            FROM purchase_credit pc
            LEFT JOIN purchase p ON p.purchaseId = pc.purchaseId
            LEFT JOIN purchase_credit_payment pcp ON pcp.purchaseCreditId = pc.purchaseCreditId
            GROUP BY pc.purchaseCreditId, pc.purchaseCreditAmount, pc.purchaseCreditOriginalAmount,
                p.purchaseDate, pc.purchaseId, pc.supplierId
            ORDER BY pc.purchaseCreditId DESC`
        );
        res.status(200).json(rows);
    }catch(error){
        return serverError(res, error, 'purchaseCreditControllers');
    }
};

// Get Purchase credit by id
const getPurchaseCreditById = async(req, res)=>{
    const {id} = req.params;

    try{
        const [rows] = await db.query(
            `SELECT pc.purchaseCreditId,
                pc.purchaseCreditAmount,
                pc.purchaseCreditOriginalAmount,
                (pc.purchaseCreditOriginalAmount - pc.purchaseCreditAmount) AS purchaseCreditPaidAmount,
                DATE_FORMAT(p.purchaseDate, '%Y-%m-%d') AS purchaseDate,
                DATE_FORMAT(MAX(pcp.purchaseCreditPaymentDate), '%Y-%m-%d') AS lastPaymentDate,
                pc.purchaseId,
                pc.supplierId
            FROM purchase_credit pc
            LEFT JOIN purchase p ON p.purchaseId = pc.purchaseId
            LEFT JOIN purchase_credit_payment pcp ON pcp.purchaseCreditId = pc.purchaseCreditId
            WHERE pc.purchaseCreditId = ?
            GROUP BY pc.purchaseCreditId, pc.purchaseCreditAmount, pc.purchaseCreditOriginalAmount,
                p.purchaseDate, pc.purchaseId, pc.supplierId`,[id]
        );
        if(rows.length === 0){
            return res.status(404).json({message:'Purchase credit not found'});
        }

        res.status(200).json(rows[0]);
    }catch(error){
        return serverError(res, error, 'purchaseCreditControllers');
    }
};

// Get Purchase Credit by Customer id 
const getPurchaseCreditBySupplierId = async(req, res)=>{
    const {supplierId} = req.params;

    try{
        const [rows] = await db.query(
            `SELECT
                pc.purchaseCreditId,
                pc.purchaseCreditAmount,
                pc.purchaseCreditOriginalAmount,
                (pc.purchaseCreditOriginalAmount - pc.purchaseCreditAmount) AS purchaseCreditPaidAmount,
                DATE_FORMAT(p.purchaseDate, '%Y-%m-%d') AS purchaseDate,
                DATE_FORMAT(MAX(pcp.purchaseCreditPaymentDate), '%Y-%m-%d') AS lastPaymentDate,
                pc.purchaseId,
                pc.supplierId
            FROM purchase_credit pc
            LEFT JOIN purchase p ON p.purchaseId = pc.purchaseId
            LEFT JOIN purchase_credit_payment pcp ON pcp.purchaseCreditId = pc.purchaseCreditId
            WHERE pc.supplierId = ?
            GROUP BY pc.purchaseCreditId, pc.purchaseCreditAmount, pc.purchaseCreditOriginalAmount,
                p.purchaseDate, pc.purchaseId, pc.supplierId
            ORDER BY pc.purchaseCreditId DESC`,[supplierId]
        );
        if(rows.length === 0){
            return res.status(404).json({message:'Purchase credit not found'});
        }

        res.status(200).json(rows);
    }catch(error){
        return serverError(res, error, 'purchaseCreditControllers');
    }
};

const getPurchaseCreditPayments = async(req, res) => {
    const {creditId} = req.params;
    try {
        const [payments] = await db.query(
            `SELECT 
                purchaseCreditPaymentId,
                purchaseCreditPaymentAmount,
                DATE_FORMAT(purchaseCreditPaymentDate, '%Y-%m-%d') AS paymentDate
            FROM purchase_credit_payment 
            WHERE purchaseCreditId = ?
            ORDER BY purchaseCreditPaymentId ASC`, [creditId]
        );
        res.status(200).json(payments);
    } catch(error) {
        return serverError(res, error, 'purchaseCreditControllers');
    }
};
//Credit Payment Made 
const createPurchaseCreditPayment = async (req, res) => {
    const { creditId } = req.params;
    const { purchaseCreditPaymentAmount, requestId } = req.body || {};
    const paymentCents = toCents(purchaseCreditPaymentAmount);
    const normalizedRequestId = normalizeRequestId(requestId);

    if (!normalizedRequestId) {
        return res.status(400).json({ message: 'A valid requestId is required' });
    }
    if (paymentCents === null || paymentCents <= 0) {
        return res.status(400).json({ message: 'A valid payment amount is required' });
    }

    let conn;
    try {
        conn = await db.getConnection();
        await conn.beginTransaction();

        const [creditRows] = await conn.query(
            'SELECT purchaseCreditAmount FROM purchase_credit WHERE purchaseCreditId = ? FOR UPDATE',
            [creditId]
        );

        if (creditRows.length === 0) {
            await conn.rollback();
            return res.status(404).json({ message: 'purchase credit not found' });
        }

        const currentCents = toCents(creditRows[0].purchaseCreditAmount);
        if (currentCents === null) {
            await conn.rollback();
            return res.status(500).json({ message: 'Invalid credit amount state' });
        }

        const [existingPayments] = await conn.query(
            `SELECT purchaseCreditPaymentId, purchaseCreditPaymentAmount
             FROM purchase_credit_payment
             WHERE purchaseCreditId = ? AND requestId = ?
             LIMIT 1`,
            [creditId, normalizedRequestId]
        );

        if (existingPayments.length > 0) {
            await conn.commit();
            return res.status(200).json({
                message: 'Payment already recorded',
                remainingAmount: centsToNumber(currentCents),
                paymentId: existingPayments[0].purchaseCreditPaymentId,
                requestId: normalizedRequestId,
                idempotent: true,
            });
        }

        if (currentCents <= 0) {
            await conn.rollback();
            return res.status(400).json({ message: 'This credit is already fully paid' });
        }

        if (paymentCents > currentCents) {
            await conn.rollback();
            return res.status(400).json({ message: 'Payment amount exceeds remaining credit amount' });
        }

        const finalCents = currentCents - paymentCents;
        const [insertResult] = await conn.query(
            'INSERT INTO purchase_credit_payment(purchaseCreditPaymentAmount, purchaseCreditId, requestId) VALUES (?, ?, ?)',
            [centsToAmount(paymentCents), creditId, normalizedRequestId]
        );

        await conn.query(
            'UPDATE purchase_credit SET purchaseCreditAmount = ? WHERE purchaseCreditId = ?',
            [centsToAmount(finalCents), creditId]
        );

        await conn.commit();
        return res.status(201).json({
            message: 'Payment recorded successfully',
            remainingAmount: centsToNumber(finalCents),
            paymentId: insertResult.insertId,
            requestId: normalizedRequestId,
            idempotent: false,
        });

    } catch (error) {
        if (conn) {
            try { await conn.rollback(); } catch (_) {}
        }
        if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062)) {
            try {
                const [rows] = await db.query(
                    `SELECT p.purchaseCreditPaymentId, c.purchaseCreditAmount
                     FROM purchase_credit_payment p
                     JOIN purchase_credit c ON c.purchaseCreditId = p.purchaseCreditId
                     WHERE p.purchaseCreditId = ? AND p.requestId = ?
                     LIMIT 1`,
                    [creditId, normalizedRequestId]
                );
                if (rows.length > 0) {
                    return res.status(200).json({
                        message: 'Payment already recorded',
                        remainingAmount: readMoney(rows[0].purchaseCreditAmount),
                        paymentId: rows[0].purchaseCreditPaymentId,
                        requestId: normalizedRequestId,
                        idempotent: true,
                    });
                }
            } catch (_) {}
        }
        return serverError(res, error, 'purchaseCreditControllers');
    } finally {
        if (conn) conn.release();
    }
};

//get supplier credit top 5
const getDashboardSupplierCredit = async (req, res) => {
    try {
        const [credit] = await db.query(
            `SELECT pc.purchaseCreditId, s.supplierName, pc.purchaseCreditAmount, pc.purchaseId
            FROM purchase_credit pc
            JOIN supplier s ON pc.supplierId = s.supplierId
            WHERE pc.purchaseCreditAmount > 0
            ORDER BY pc.purchaseCreditId DESC
            LIMIT 5`
        );
        res.status(200).json(credit);
    } catch (error) {
        return serverError(res, error, 'purchaseCreditControllers');
    }
};

module.exports = {
    getPurchaseCredit,getPurchaseCreditById,getPurchaseCreditBySupplierId,createPurchaseCreditPayment,getPurchaseCreditPayments,getDashboardSupplierCredit
};
