const express = require('express');
const healthController = require('../controllers/healthController');
const usersRouter = require('./users');

const router = express.Router();

router.get('/health', healthController.health);
router.use(usersRouter);

module.exports = router;
