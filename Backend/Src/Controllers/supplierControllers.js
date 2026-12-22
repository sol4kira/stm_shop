const db = require('../Config/db');
const { serverError } = require('../Utils/http.js');
const { normalizeText, normalizePhone } = require('../Utils/validate.js');

function readOptionalText(value, maxLength) {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length <= maxLength ? trimmed : null;
}

function readSupplierBody(body) {
    const supplierName = normalizeText(body?.supplierName, 120);
    const supplierPhoneNumber = normalizePhone(body?.supplierPhoneNumber);
    const supplierTin = readOptionalText(body?.supplierTin, 64);
    const supplierCompany = readOptionalText(body?.supplierCompany, 120);
    if (
        !supplierName ||
        !supplierPhoneNumber ||
        supplierTin === null ||
        supplierCompany === null
    ) {
        return null;
    }
    return { supplierName, supplierPhoneNumber, supplierTin, supplierCompany };
}

function wantsArchived(req) {
    return String(req.query?.includeArchived || '').toLowerCase() === 'true';
}

//Get All Suppliers
const getAllSuppliers = async(req,res) => {
    try{
        const sql = wantsArchived(req)
            ? 'SELECT * FROM supplier ORDER BY supplierId ASC'
            : 'SELECT * FROM supplier WHERE isActive = 1 ORDER BY supplierId ASC';
        const [rows] = await db.query(sql);
        res.status(200).json(rows);
    }catch(error){
        return serverError(res, error, 'supplierControllers');
    }
};

//Get Supplier By Id
const getSupplierById = async(req,res) => {
    try{
        const {id} = req.params;
        const [rows] = await db.query(
            'SELECT * FROM supplier WHERE supplierId = ?',[id]
        );

        if(rows.length === 0){
            return res.status(404).json({message:'Supplier not found'});
        }
        res.status(200).json(rows[0]);
    }catch(error){
        return serverError(res, error, 'supplierControllers');
    }
};

//Get supplier by name
const getSupplierByName = async(req,res) => {
    try{
        const {name} = req.params;
        const [rows] = await db.query(
            'SELECT * FROM supplier WHERE supplierName = ? AND isActive = 1',[name]
        );

        if(rows.length === 0){
            return res.status(404).json({message:'Supplier not found'});
        }
        res.status(200).json(rows[0]);
    }catch(error){
        return serverError(res, error, 'supplierControllers');
    }
};

//Create new supplier
const createSupplier = async(req,res)=>{
    try{
        const fields = readSupplierBody(req.body);
        if(!fields){
            return res.status(400).json({message:'A supplier name and a valid phone number are required'});
        }

        const [result] = await db.query(
            'INSERT INTO supplier (supplierName, supplierPhoneNumber, supplierTin, supplierCompany) VALUES (?, ?, ?, ?)',
            [fields.supplierName, fields.supplierPhoneNumber, fields.supplierTin, fields.supplierCompany]
        );
        res.status(201).json({message:'Supplier added', supplierId: result.insertId, supplier_id: result.insertId});
    }catch(error){
        return serverError(res, error, 'supplierControllers');
    }
};

//Update supplier information
const updateSupplier = async(req,res)=>{
    try{
        const {id} = req.params;
        const fields = readSupplierBody(req.body);
        if(!fields){
            return res.status(400).json({message:'A supplier name and a valid phone number are required'});
        }
        const [result] = await db.query(
            'UPDATE supplier SET supplierName = ?, supplierPhoneNumber = ?, supplierTin = ?, supplierCompany = ? WHERE supplierId = ? AND isActive = 1',
            [fields.supplierName, fields.supplierPhoneNumber, fields.supplierTin, fields.supplierCompany, id]
        );

        if(result.affectedRows === 0){
            return res.status(404).json({message:'Supplier not found'});
        }
        res.status(200).json({message:'Supplier information updated'});
    }catch(error){
        return serverError(res, error, 'supplierControllers');
    }
};

//Archive a supplier. Rows are never hard-deleted because purchases reference them.
const deleteSupplier = async(req,res)=>{
    try{
        const {id} = req.params;
        const [result] = await db.query(
            'UPDATE supplier SET isActive = 0 WHERE supplierId = ? AND isActive = 1',[id]
        );

        if(result.affectedRows === 0){
            return res.status(404).json({message:'Supplier not found'});
        }
        res.status(200).json({message:'Supplier archived'});
    }catch(error){
        return serverError(res, error, 'supplierControllers');
    }
};

//Restore an archived supplier
const restoreSupplier = async(req,res)=>{
    try{
        const {id} = req.params;
        const [result] = await db.query(
            'UPDATE supplier SET isActive = 1 WHERE supplierId = ? AND isActive = 0',[id]
        );

        if(result.affectedRows === 0){
            return res.status(404).json({message:'Supplier not found'});
        }
        res.status(200).json({message:'Supplier restored'});
    }catch(error){
        return serverError(res, error, 'supplierControllers');
    }
};

module.exports = {
    getAllSuppliers,getSupplierById,getSupplierByName,createSupplier,updateSupplier,deleteSupplier,restoreSupplier
};
