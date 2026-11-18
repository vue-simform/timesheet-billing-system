import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z, ZodError } from 'zod';
import { hasDbErrorTag } from '../utils/dbErrors';
import { HttpError } from '../utils/HttpError';
import { logger } from '../lib/logger';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(HttpError.notFound(`Route ${req.method} ${req.path} not found`));
};

// Responses never include stack traces, SQL, or internal messages.
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Invalid request', details: z.flattenError(err) },
    });
    return;
  }

  // Our Postgres triggers raise tagged errors; Prisma wraps them, so match on the tag (utils/dbErrors.ts).
  // This catches a lock that committed after the entry service's own 423 pre-check.
  if (hasDbErrorTag(err, 'PERIOD_LOCKED')) {
    res.status(423).json({ error: { code: 'PERIOD_LOCKED', message: 'This period is locked' } });
    return;
  }
  if (hasDbErrorTag(err, 'PERIOD_ALREADY_LOCKED') || hasDbErrorTag(err, 'LOCK_HISTORY_IMMUTABLE')) {
    res.status(409).json({ error: { code: 'CONFLICT', message: 'This lock was changed by someone else. Reload and try again.' } });
    return;
  }

  // Body-parser errors (malformed JSON, oversized body)
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed JSON body' } });
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' } });
    return;
  }

  logger.error({ err, reqId: req.id }, 'Unhandled error');
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', requestId: req.id },
  });
};
