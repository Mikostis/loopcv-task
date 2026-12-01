// Expected errors (bad input, not found) carry an HTTP status the errorHandler can send as is.
class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.details = details;
  }
}

module.exports = AppError;
