import { forbidden, unauthorized } from '../utils/AppError.js';

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!allowedRoles.includes(req.user.role)) {
      return next(forbidden('Your role is not allowed to access this resource.'));
    }
    return next();
  };
}
