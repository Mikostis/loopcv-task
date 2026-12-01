const AppError = require('../errors/AppError');

// Express only treats a middleware as an error handler when it has 4 arguments.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  // AppError, or errors like invalid JSON / too large body from express.json that already carry a status.
  const known = err instanceof AppError || (Number.isInteger(err.status) && err.status >= 400 && err.status < 600);
  const status = known ? err.status : 500;
  const message = status < 500 ? err.message : 'Internal server error';

  if (status >= 500) req.log.error({ err }, 'Request failed');
  else req.log.warn({ status, details: err.details }, err.message);

  const body = { error: { message, requestId: req.id } };
  if (status < 500 && err.details) body.error.details = err.details;
  res.status(status).json(body);
}

module.exports = errorHandler;
