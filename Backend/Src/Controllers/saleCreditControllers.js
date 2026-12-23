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

//Get all sale Credit
const  getSaleCredit = async(req,res)=>{

    try{
        const [rows] = await db.query(
            `SELECT sc.saleCreditId,
                sc.saleCreditAmount,
                sc.saleCreditOriginalAmount,
                (sc.saleCreditOriginalAmount - sc.saleCreditAmount) AS saleCreditPaidAmount,
                DATE_FORMAT(s.saleDate, '%Y-%m-%d') AS saleDate,
                DATE_FORMAT(MAX(scp.saleCreditPaymentDate), '%Y-%m-%d') AS lastPaymentDate,
                sc.saleId,
                sc.customerId
            FROM sale_credit sc
            LEFT JOIN sale s ON s.saleId = sc.saleId
            LEFT JOIN sale_credit_payment scp ON scp.saleCreditId = sc.saleCreditId
            GROUP BY sc.saleCreditId, sc.saleCreditAmount, sc.saleCreditOriginalAmount,
                s.saleDate, sc.saleId, sc.customerId
            ORDER BY sc.saleCreditId DESC`
        );

        res.status(200).json(rows);
    }catch(error){
        return serverError(res, error, 'saleCreditControllers');
    }
};

// Get sale credit by id
const getSaleCreditById = async(req, res)=>{
    const {id} = req.params;

    try{
        const [rows] = await db.query(
            `SELECT sc.saleCreditId,
                sc.saleCreditAmount,
                sc.saleCreditOriginalAmount,
                (sc.saleCreditOriginalAmount - sc.saleCreditAmount) AS saleCreditPaidAmount,
                DATE_FORMAT(s.saleDate, '%Y-%m-%d') AS saleDate,
                DATE_FORMAT(MAX(scp.saleCreditPaymentDate), '%Y-%m-%d') AS lastPaymentDate,
                sc.saleId,
                sc.customerId
            FROM sale_credit sc
            LEFT JOIN sale s ON s.saleId = sc.saleId
            LEFT JOIN sale_credit_payment scp ON scp.saleCreditId = sc.saleCreditId
            WHERE sc.saleCreditId = ?
            GROUP BY sc.saleCreditId, sc.saleCreditAmount, sc.saleCreditOriginalAmount,
                s.saleDate, sc.saleId, sc.customerId`,[id]
        );
        if(rows.length === 0){
            return res.status(404).json({message:'Sale credit not found'});
        }

        res.status(200).json(rows[0]);
    }catch(error){
        return serverError(res, error, 'saleCreditControllers');
    }
};

// Get sale Credit by Customer id 
const getSaleCreditByCustomerId = async(req, res)=>{
    const {customerId} = req.params;

    try{
        const [rows] = await db.query(
            `SELECT
                sc.saleCreditId,
                sc.saleCreditAmount,
                sc.saleCreditOriginalAmount,
                (sc.saleCreditOriginalAmount - sc.saleCreditAmount) AS saleCreditPaidAmount,
                DATE_FORMAT(s.saleDate, '%Y-%m-%d') AS saleDate,
                DATE_FORMAT(MAX(scp.saleCreditPaymentDate), '%Y-%m-%d') AS lastPaymentDate,
                sc.saleId,
                sc.customerId
            FROM sale_credit sc
            LEFT JOIN sale s ON s.saleId = sc.saleId
            LEFT JOIN sale_credit_payment scp ON scp.saleCreditId = sc.saleCreditId
            WHERE sc.customerId = ?
            GROUP BY sc.saleCreditId, sc.saleCreditAmount, sc.saleCreditOriginalAmount,
                s.saleDate, sc.saleId, sc.customerId
            ORDER BY sc.saleCreditId DESC`,[customerId]
        );
        if(rows.length === 0){
            return res.status(404).json({message:'Sale credit not found'});
        }

        res.status(200).json(rows);
    }catch(error){
        return serverError(res, error, 'saleCreditControllers');
    }
};

// Sum of unpaid customer credit; 0 when the customer has no open credits.
const getCustomerOutstandingDebt = async (req, res) => {
    const { customerId } = req.params;
    try {
        const [rows] = await db.query(
            `SELECT COALESCE(SUM(saleCreditAmount), 0) AS outstandingDebt
               FROM sale_credit
              WHERE customerId = ? AND saleCreditAmount > 0`,
            [customerId]
        );
        res.status(200).json({
            customerId: Number(customerId),
            outstandingDebt: readMoney(rows[0]?.outstandingDebt) ?? 0,
        });
    } catch (error) {
        return serverError(res, error, 'saleCreditControllers');
    }
};

const getSaleCreditPayments = async(req, res) => {
    const {creditId} = req.params;
    try {
        const [payments] = await db.query(
            `SELECT 
                saleCreditPaymentId,
                saleCreditPaymentAmount,
                DATE_FORMAT(saleCreditPaymentDate, '%Y-%m-%d') AS paymentDate
            FROM sale_credit_payment 
            WHERE saleCreditId = ?
            ORDER BY saleCreditPaymentId ASC`, [creditId]
        );
        res.status(200).json(payments);
    } catch(error) {
        return serverError(res, error, 'saleCreditControllers');
    }
};

//Credit Payment Made 
const createSaleCreditPayment = async (req, res) => {
    const { creditId } = req.params;
    const { saleCreditPaymentAmount, requestId } = req.body || {};
    const paymentCents = toCents(saleCreditPaymentAmount);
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

        const [saleRows] = await conn.query(
            'SELECT saleCreditAmount FROM sale_credit WHERE saleCreditId = ? FOR UPDATE',
            [creditId]
        );

        if (saleRows.length === 0) {
            await conn.rollback();
            return res.status(404).json({ message: 'sale credit not found' });
        }

        const currentCents = toCents(saleRows[0].saleCreditAmount);
        if (currentCents === null) {
            await conn.rollback();
            return res.status(500).json({ message: 'Invalid credit amount state' });
        }

        const [existingPayments] = await conn.query(
            `SELECT saleCreditPaymentId, saleCreditPaymentAmount
             FROM sale_credit_payment
             WHERE saleCreditId = ? AND requestId = ?
             LIMIT 1`,
            [creditId, normalizedRequestId]
        );

        if (existingPayments.length > 0) {
            await conn.commit();
            return res.status(200).json({
                message: 'Payment already recorded',
                remainingAmount: centsToNumber(currentCents),
                paymentId: existingPayments[0].saleCreditPaymentId,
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
            'INSERT INTO sale_credit_payment(saleCreditPaymentAmount, saleCreditId, requestId) VALUES (?, ?, ?)',
            [centsToAmount(paymentCents), creditId, normalizedRequestId]
        );
        await conn.query(
            'UPDATE sale_credit SET saleCreditAmount = ? WHERE saleCreditId = ?',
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
        // Idempotency race: if unique requestId exists, return existing record.
        if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062)) {
            try {
                const [rows] = await db.query(
                    `SELECT p.saleCreditPaymentId, c.saleCreditAmount
                     FROM sale_credit_payment p
                     JOIN sale_credit c ON c.saleCreditId = p.saleCreditId
                     WHERE p.saleCreditId = ? AND p.requestId = ?
                     LIMIT 1`,
                    [creditId, normalizedRequestId]
                );
                if (rows.length > 0) {
                    return res.status(200).json({
                        message: 'Payment already recorded',
                        remainingAmount: readMoney(rows[0].saleCreditAmount),
                        paymentId: rows[0].saleCreditPaymentId,
                        requestId: normalizedRequestId,
                        idempotent: true,
                    });
                }
            } catch (_) {}
        }
        return serverError(res, error, 'saleCreditControllers');
    } finally {
        if (conn) conn.release();
    }
};

//get sell credit top 5
const getDashboardCustomerCredit = async (req, res) => {
    try {
        const [credit] = await db.query(
            `SELECT sc.saleCreditId, c.customerName, sc.saleCreditAmount, sc.saleId
            FROM sale_credit sc
            JOIN customer c ON sc.customerId = c.customerId
            WHERE sc.saleCreditAmount > 0
            ORDER BY sc.saleCreditId DESC
            LIMIT 5`
        );
        res.status(200).json(credit);
    } catch (error) {
        return serverError(res, error, 'saleCreditControllers');
    }
};

//credit summery
const getCustomerCreditReportSummary = async (req,res) =>{
    try{
        const [result] = await db.query(
        `SELECT COALESCE(SUM(saleCreditAmount),0) AS totalOwed,
            COUNT(*) AS totalCount
         FROM sale_credit
         WHERE saleCreditAmount > 0
        `);
        res.status(200).json(result[0]);
    }catch(error){
        return serverError(res, error, 'saleCreditControllers');
    }
}

// customer credit report
const getCustomerCreditsReportDetails = async (req,res) =>{
    const { page, limit, offset } = parsePagination(req.query);
    try{
        const [credit] = await db.query(
            `SELECT c.customerName,
                    sc.saleCreditAmount,
                    sc.saleCreditOriginalAmount,
                    (sc.saleCreditOriginalAmount - sc.saleCreditAmount) AS saleCreditPaidAmount,
                    DATE_FORMAT(s.saleDate, '%Y-%m-%d') AS saleDate,
                    DATE_FORMAT(MAX(scp.saleCreditPaymentDate), '%Y-%m-%d') AS lastPaymentDate,
                    sc.saleId
            FROM sale_credit sc
            JOIN customer c ON sc.customerId = c.customerId
            LEFT JOIN sale s ON s.saleId = sc.saleId
            LEFT JOIN sale_credit_payment scp ON scp.saleCreditId = sc.saleCreditId
            WHERE sc.saleCreditAmount > 0
            GROUP BY c.customerName, sc.saleCreditAmount, sc.saleCreditOriginalAmount,
                s.saleDate, sc.saleId, sc.saleCreditId
            ORDER BY sc.saleCreditId DESC
            LIMIT ? OFFSET ?`,
            [limit, offset]
        );
        const [countResult] = await db.query(
            `SELECT COUNT(*) AS totalRows
             FROM sale_credit
             WHERE saleCreditAmount > 0`
        );
        const totalRows = Number(countResult[0]?.totalRows || 0);

        res.status(200).json({
            rows: credit,
            totalRows,
            totalPages: Math.ceil(totalRows / limit),
            currentPage: page
        });
    }catch(error){
        return serverError(res, error, 'saleCreditControllers');
    }
}

module.exports = {
    getSaleCredit,getSaleCreditById,getSaleCreditByCustomerId,getCustomerOutstandingDebt,createSaleCreditPayment,getSaleCreditPayments,getDashboardCustomerCredit,getCustomerCreditsReportDetails,getCustomerCreditReportSummary
};
