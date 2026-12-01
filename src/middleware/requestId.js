const crypto = require('crypto');

// Reuse the caller's id so one request can be traced across services and logs.
function requestId(req, res, next) {
  req.id = req.get('x-request-id') || crypto.randomUUID();
  res.set('x-request-id', req.id);
  next();
}

module.exports = requestId;
