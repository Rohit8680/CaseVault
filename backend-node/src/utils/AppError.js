export class AppError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }
}

export const badRequest = (code, msg, details) => new AppError(400, code, msg, details);
export const unauthorized = (msg = 'Authentication required.', code = 'UNAUTHORIZED') =>
  new AppError(401, code, msg);
export const forbidden = (msg = 'You do not have permission to perform this action.', code = 'FORBIDDEN') =>
  new AppError(403, code, msg);
export const notFound = (msg = 'Resource not found.', code = 'NOT_FOUND') =>
  new AppError(404, code, msg);
export const conflict = (msg, code = 'CONFLICT', details) =>
  new AppError(409, code, msg, details);
export const tooMany = (msg = 'Too many requests. Please slow down.') =>
  new AppError(429, 'RATE_LIMITED', msg);
