const pino = require('pino');
const config = require('./config');

// One shared instance so api, worker and pino-http write the same JSON format.
module.exports = pino({ level: config.LOG_LEVEL });
