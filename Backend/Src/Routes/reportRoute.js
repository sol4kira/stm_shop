const express = require('express');
const router = express.Router();

const { getDataRange } = require('../Controllers/reportControllers.js');

router.get('/data-range', getDataRange);

module.exports = router;
