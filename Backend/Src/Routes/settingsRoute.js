const express = require('express');
const router = express.Router();

const { getSettings, updateSettings } = require('../Controllers/settingsControllers.js');
const { requireRole } = require('../Middleware/auth.js');

router.get('/', getSettings);
router.put('/', requireRole('owner'), updateSettings);

module.exports = router;
