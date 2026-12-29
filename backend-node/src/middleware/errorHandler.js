import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: 'API route not found.' },
  });
}

export function errorHandler(err, req, res, _next) {
  if (err?.isOperational) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
        requestId: req.requestId,
      },
    });
  }

  // Mongoose duplicate key -> 409 Conflict
  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern || {});
    return res.status(409).json({
      error: {
        code: 'DUPLICATE_KEY',
        message: `A record with the same ${fields.join(', ')} already exists.`,
        requestId: req.requestId,
      },
    });
  }

  // Invalid Mongo ObjectId cast -> 400
  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({
      error: {
        code: 'INVALID_ID',
        message: `Invalid identifier format for "${err.path}".`,
        requestId: req.requestId,
      },
    });
  }

  // Malformed JSON body
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Request body contains malformed JSON.',
        requestId: req.requestId,
      },
    });
  }

  logger.error('Unhandled API error', {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl,
    error: err?.message,
  });

  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong while processing your request.',
      requestId: req.requestId,
    },
  });
}
