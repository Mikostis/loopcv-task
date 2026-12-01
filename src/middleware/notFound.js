const AppError = require('../errors/AppError');

function notFound(req, res, next) {
  next(new AppError(404, 'Route not found'));
}

module.exports = notFound;
