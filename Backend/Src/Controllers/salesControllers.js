const db = require('../Config/db');

function toMoney(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return null;
    return Math.round(num * 100) / 100;
}

function buildDateRange(from, to, endExclusive) {
    if (endExclusive) {
        return { clause: 'saleDate >= ? AND saleDate < ?', params: [from, endExclusive] };
    }
    return { clause: 'saleDate >= ? AND saleDate < DATE_ADD(?, INTERVAL 1 DAY)', params: [from, to] };
}

// Exports request the full range in one call; cap high enough to include every row.
const REPORT_EXPORT_MAX_ROWS = 10000;

//create sale records
const createSale = async(req,res)=>{
    const {customerId, items,payment,credit, requestId} = req.body || {};
    const connection = await db.getConnection();
    const normalizedRequestId = typeof requestId === 'string' ? requestId.trim() : '';

    try{
        if (!normalizedRequestId) {
            return res.status(400).json({ message: 'requestId is required' });
        }
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'At least one sale item is required' });
        }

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
                saleTotalAmount: toMoney(existingSales[0].saleTotalAmount),
                requestId: normalizedRequestId,
                idempotent: true,
            });
        }

        const [saleResult] = await connection.query(
            'INSERT INTO sale (saleTotalAmount,customerId,requestId) VALUES (?,?,?)',
            [0, customerId, normalizedRequestId]
        );

        const saleId = saleResult.insertId;

        let totalAmount = 0;

        for(const item of items){
            const quantity = Number(item.quantity);
            const salePrice = toMoney(item.salePrice);
            if (!Number.isInteger(quantity) || quantity <= 0 || salePrice === null || salePrice < 0) {
                await connection.rollback();
                return res.status(400).json({ message: 'Invalid sale item quantity or price' });
            }

            const itemTotal = toMoney(salePrice * quantity);
            totalAmount = toMoney(totalAmount + itemTotal);

            const [stockResult] = await connection.query(
                `UPDATE product
                 SET productQuantity = productQuantity - ?
                 WHERE productId = ?
                   AND productQuantity >= ?`,
                [quantity, item.productId, quantity]
            );

            if (!stockResult || stockResult.affectedRows !== 1) {
                await connection.rollback();
                return res.status(409).json({ message: `Insufficient stock for product ${item.productId}` });
            }

            await connection.query(
                'UPDATE product SET isActive = IF(productQuantity <= 0, 0, 1) WHERE productId = ?',
                [item.productId]
            );

            await connection.query(
                'INSERT INTO sale_item(salePrice,quantity,productId,saleId) VALUES (?,?,?,?)',
                [salePrice, quantity, item.productId, saleId]
            );
        }

        await connection.query(
            'UPDATE sale SET saleTotalAmount = ? WHERE saleId = ?',[totalAmount,saleId]
        );
        await connection.query(
            'INSERT INTO sale_payment(salePaymentType,salePaymentAmount,saleId) VALUES(?,?,?)',
            [payment.salePaymentType,payment.salePaymentAmount,saleId]
        );
        //insert Sale Credit
        if (payment.salePaymentType === 'credit') {
            await connection.query(
            'INSERT INTO sale_credit(saleCreditAmount, saleCreditDueDate, saleId, customerId) VALUES (?,?,?,?)',
            [credit.saleCreditAmount, credit.saleCreditDueDate, saleId, customerId]
        );
        }
        await connection.commit();
        res.status(201).json({message:"Sale have been recorded successfully",saleId, saleTotalAmount: totalAmount, requestId: normalizedRequestId, idempotent: false})
    }catch(error){
        try { await connection.rollback(); } catch (_) {}
        if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062) && normalizedRequestId) {
            try {
                const [rows] = await db.query('SELECT saleId, saleTotalAmount FROM sale WHERE requestId = ? LIMIT 1', [normalizedRequestId]);
                if (rows.length > 0) {
                    return res.status(200).json({
                        message: 'Sale already recorded',
                        saleId: rows[0].saleId,
                        saleTotalAmount: toMoney(rows[0].saleTotalAmount),
                        requestId: normalizedRequestId,
                        idempotent: true,
                    });
                }
            } catch (_) {}
        }
        res.status(500).json({message:"Sale failed",error:error.message});
    }finally{
        connection.release();
    }
};

//Get all sales
const getAllSale = async(req,res)=>{

    try{
        const [rows] = await db.query(
            `SELECT s.saleId,
                DATE_FORMAT(s.saleDate,'%Y-%m-%d') AS saleDate,
                TIME_FORMAT(s.saleDate,'%H:%i:%s') AS saleTime,
                s.saleTotalAmount, 
                s.customerId,
                sp.salePaymentType
            FROM sale s
            LEFT JOIN sale_payment sp ON s.saleId = sp.saleId`
        );

    res.status(200).json(rows);
    }catch(error){
        res.status(500).json({message:'Server error',error:error.message});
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
            'SELECT * FROM sale_item WHERE saleId =?',[id]
        );

        const [payment] = await db.query(
            'SELECT * FROM sale_payment WHERE saleId = ?', [id]
        );

        res.status(200).json({
            sales,
            items,
            payment
        });
    }catch(error){
        res.status(500).json({message:'Server error.',error:error.message})
    }
};

//today's total sale
const getDashboardSalesTotal = async (req, res) => {
    try {
        const [result] = await db.query(
            `SELECT COALESCE(SUM(saleTotalAmount), 0) AS todaysSalesTotal
            FROM sale
            WHERE DATE(saleDate) = CURDATE()`
        );
        res.status(200).json(result[0]);
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

// Sales report summary
const getSalesSummary = async (req, res) => {
    const { from, to, endExclusive } = req.query;
    try {
        const range = buildDateRange(from, to, endExclusive);
        const [result] = await db.query(
            `SELECT COALESCE(SUM(saleTotalAmount), 0) AS totalAmount,
                    COUNT(*) AS totalCount
             FROM sale
             WHERE ${range.clause}`,
            range.params
        );
        res.status(200).json(result[0]);
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

//Sales report detail
const getSalesDetails = async (req, res) => {
    const { from, to, endExclusive, page = 1, limit = 10 } = req.query;
    const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), REPORT_EXPORT_MAX_ROWS);
    const safePage = Math.max(Number(page) || 1, 1);
    const offset = (safePage - 1) * safeLimit;
    try {
        const range = buildDateRange(from, to, endExclusive);
        const [rows] = await db.query(
            `SELECT s.saleId, s.saleTotalAmount, s.saleDate,ss.salePaymentType, c.customerName
             FROM sale s
             LEFT JOIN sale_payment ss on s.saleId = ss.saleId
             LEFT JOIN customer as c on s.customerId = c.customerId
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
        res.status(500).json({ message: 'Server error', error: error.message });
    }
};

module.exports = {
    createSale,getAllSale,getSaleById,getDashboardSalesTotal,getSalesDetails,getSalesSummary
};
