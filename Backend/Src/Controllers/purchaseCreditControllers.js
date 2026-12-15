const db =require('../Config/db');

function toMoney(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return null;
    return Math.round(num * 100) / 100;
}

//Get all Purchase Credit
const  getPurchaseCredit = async(req,res)=>{

    try{
        const [rows] = await db.query(
            `SELECT purchaseCreditId,
                purchaseCreditAmount,
                DATE_FORMAT(purchaseCreditDueDate, '%Y-%m-%d') AS purchaseDate,
                purchaseId,
                supplierId
            FROM purchase_credit`
        );
        res.status(200).json(rows);
    }catch(error){
        res.status(500).json({message:'Server error.',error:error.message});
    }
};

// Get Purchase credit by id
const getPurchaseCreditById = async(req, res)=>{
    const {id} = req.params;

    try{
        const [rows] = await db.query(
            `SELECT purchaseCreditId,
                purchaseCreditAmount,
                DATE_FORMAT(purchaseCreditDueDate, '%Y-%m-%d') AS purchaseCreditDate,
                purchaseId,
                supplierId
            FROM purchase_credit WHERE purchaseCreditId =?`,[id]
        );
        if(rows.length === 0){
            return res.status(404).json({message:'Purchase Credit not found.'});
        }

        res.status(200).json({rows});
    }catch(error){
        res.status(500).json({message:'Server error.',error:error.message})
    }
};

// Get Purchase Credit by Customer id 
const getPurchaseCreditBySupplierId = async(req, res)=>{
    const {supplierId} = req.params;

    try{
        const [rows] = await db.query(
            `SELECT 
                purchaseCreditId,
                purchaseCreditAmount,
                DATE_FORMAT(purchaseCreditDueDate, '%Y-%m-%d') AS purchaseCreditDate,
                purchaseId,
                supplierId
            FROM purchase_credit WHERE supplierId=?`,[supplierId]
        );
        if(rows.length === 0){
            return res.status(404).json({message:'Purchase Credit not found.'});
        }

        res.status(200).json({rows});
    }catch(error){
        res.status(500).json({message:'Server error.',error:error.message})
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
            WHERE purchaseCreditId = ?`, [creditId]
        );
        res.status(200).json(payments);
    } catch(error) {
        res.status(500).json({message: 'Server error.', error: error.message});
    }
};
//Credit Payment Made 
const createPurchaseCreditPayment = async (req, res) => {
    const { creditId } = req.params;
    const { purchaseCreditPaymentAmount, requestId } = req.body || {};
    const paymentAmount = toMoney(purchaseCreditPaymentAmount);
    const normalizedRequestId = typeof requestId === 'string' ? requestId.trim() : '';

    if (!normalizedRequestId) {
        return res.status(400).json({ message: 'requestId is required' });
    }
    if (paymentAmount === null || paymentAmount <= 0) {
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

        const currentAmount = toMoney(creditRows[0].purchaseCreditAmount);
        if (currentAmount === null) {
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
                remainingAmount: currentAmount,
                paymentId: existingPayments[0].purchaseCreditPaymentId,
                requestId: normalizedRequestId,
                idempotent: true,
            });
        }

        if (currentAmount <= 0) {
            await conn.rollback();
            return res.status(400).json({ message: 'This credit is already fully paid' });
        }

        if (paymentAmount > currentAmount) {
            await conn.rollback();
            return res.status(400).json({ message: 'Payment amount exceeds remaining credit amount' });
        }

        const finalAmount = toMoney(currentAmount - paymentAmount);
        const [insertResult] = await conn.query(
            'INSERT INTO purchase_credit_payment(purchaseCreditPaymentAmount, purchaseCreditId, requestId) VALUES (?, ?, ?)',
            [paymentAmount, creditId, normalizedRequestId]
        );

        await conn.query(
            'UPDATE purchase_credit SET purchaseCreditAmount = ? WHERE purchaseCreditId = ?',
            [finalAmount, creditId]
        );

        await conn.commit();
        return res.status(201).json({
            message: 'Payment recorded successfully',
            remainingAmount: finalAmount,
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
                        remainingAmount: toMoney(rows[0].purchaseCreditAmount),
                        paymentId: rows[0].purchaseCreditPaymentId,
                        requestId: normalizedRequestId,
                        idempotent: true,
                    });
                }
            } catch (_) {}
        }
        return res.status(500).json({ message: 'Server error', error: error.message });
    } finally {
        if (conn) conn.release();
    }
};

//get supplier credit top 5
const getDashboardSupplierCredit = async (req, res) => {
    try {
        const [credit] = await db.query(
            `SELECT pc.purchaseCreditId, s.supplierName,pc.purchaseCreditAmount,pc.purchaseCreditDueDate,pc.purchaseId
            FROM purchase_credit pc
            JOIN supplier s ON pc.supplierId = s.supplierId
            WHERE pc.purchaseCreditAmount > 0
            ORDER BY pc.purchaseCreditDueDate ASC`
        );
        res.status(200).json(credit);
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

module.exports = {
    getPurchaseCredit,getPurchaseCreditById,getPurchaseCreditBySupplierId,createPurchaseCreditPayment,getPurchaseCreditPayments,getDashboardSupplierCredit
};
