const express = require('express');
const pinoHttp = require('pino-http');
const logger = require('./logger');
const requestId = require('./middleware/requestId');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const routes = require('./routes');

const app = express();

// Order matters: the request id must exist before pino-http logs it, and notFound/errorHandler
// must come last so they catch everything the routes above did not handle.
app.use(requestId);
// Reuse req.id so access logs and response header share the same id.
app.use(pinoHttp({ logger, genReqId: (req) => req.id }));
app.use(express.json({ limit: '100kb' }));
app.use(routes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
