const db = require('../Config/db.js')
const { serverError } = require('../Utils/http.js');

//Get all customer
const getCustomer = async(req,res)=>{
    try{
        const [rows]= await db.query(
           ' SELECT * FROM customer'
        )
        res.status(200).json(rows)
    }catch(error){
        return serverError(res, error, 'customerControllers');
    }
};

//Get customer by id
const getCustomerById = async(req,res)=>{
    try{
        const {id} = req.params;
    const [rows] = await db.query(
        'SELECT * FROM customer WHERE customerId=?',[id]
    );

    if(rows.length === 0){
        return res.status(404).json({message:'Customer not found'});
    }
    res.status(200).json(rows[0])
    }catch(error){
        return serverError(res, error, 'customerControllers');
    }
};

//Get customer by name
const getCustomerByName = async(req,res)=>{
    try{
        const {name} = req.params;
        const [rows] = await db.query(
        'SELECT * FROM customer WHERE customerName=?',[name]
    );

    if(rows.length === 0){
        return res.status(404).json({message:'Customer not found'});
    }
    res.status(200).json(rows[0])
    }catch(error){
        return serverError(res, error, 'customerControllers');
    }
};

//Create new customer
const createCustomer = async(req,res)=>{

    try{
        const{
            customerId,customerName,customerPhoneNumber,
        }= req.body

        if(!customerId|| !customerName || !customerPhoneNumber){
            return res.status(400).json({message:'Required filled are not filled'});
        }
        if(!/^\d{10}$/.test(customerPhoneNumber)){
            return res.status(400).json({message:"Phone Number must be 10 digits"})
        }

        const[result] = await db.query(
            'INSERT INTO customer(customerId,customerName,customerPhoneNumber) VALUES(?,?,?)',
            [customerId,customerName,customerPhoneNumber]
        );
        res.status(201).json({message:'New Customer have been added, customerId: result.insertId'});
    }catch(error){
        return serverError(res, error, 'customerControllers');
    }
};

//Update customer information 
const updateCustomer = async(req,res)=>{
    try{
        const{id} = req.params;
        // customerId 0 is the walk-in sentinel: a system record, not editable.
        if (Number(id) === 0) {
            return res.status(400).json({message:'The walk-in customer is a system record and cannot be modified.'});
        }
        const {
            customerName,customerPhoneNumber
        }=req.body || {};
        const [result] = await db.query(
            'UPDATE customer SET customerName = ?, customerPhoneNumber = ? WHERE customerId=?',
            [customerName,customerPhoneNumber,id]
        );

        if(result.affectedRows === 0){
            return res.status(404).json({message:'Supplier Not found'});
        }
        res.status(200).json({message:'Customer information have been updated. '})
    }catch(error){
        return serverError(res, error, 'customerControllers');
    }
};

//Delete customer Information
const deleteCustomer= async(req,res)=>{
    try{
        const {id} = req.params
        // customerId 0 is the walk-in sentinel: a system record, not deletable.
        if (Number(id) === 0) {
            return res.status(400).json({message:'The walk-in customer is a system record and cannot be deleted.'});
        }
        const[result] = await db.query(
            'DELETE FROM customer WHERE customerId =?',[id]
        );

        if(result.affectedRows === 0){
            return res.status(404).json({message:'Customer not found'});
        }
        res.status(200).json({message:'Customer have been deleted successfully'});
    }catch(error){
        return serverError(res, error, 'customerControllers');
    }
};

module.exports = {
    getCustomer,getCustomerById,getCustomerByName,createCustomer,updateCustomer,deleteCustomer
}