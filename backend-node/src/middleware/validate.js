import { badRequest } from '../utils/AppError.js';

export function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    const errors = [];
    if (body) {
      const parsed = body.safeParse(req.body);
      if (!parsed.success) {
        errors.push(...parsed.error.issues.map((i) => ({ in: 'body', path: i.path.join('.'), message: i.message })));
      } else {
        req.body = parsed.data;
      }
    }
    if (query) {
      const parsed = query.safeParse(req.query);
      if (!parsed.success) {
        errors.push(...parsed.error.issues.map((i) => ({ in: 'query', path: i.path.join('.'), message: i.message })));
      } else {
        req.query = parsed.data;
      }
    }
    if (params) {
      const parsed = params.safeParse(req.params);
      if (!parsed.success) {
        errors.push(...parsed.error.issues.map((i) => ({ in: 'params', path: i.path.join('.'), message: i.message })));
      } else {
        req.params = parsed.data;
      }
    }
    if (errors.length > 0) {
      return next(badRequest('VALIDATION_ERROR', 'Request validation failed.', errors));
    }
    return next();
  };
}
