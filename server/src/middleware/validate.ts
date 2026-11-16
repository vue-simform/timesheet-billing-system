import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

interface Schemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

// Parses (and replaces) body/query/params with the schema output. A ZodError becomes a 400 in errorHandler.
export function validate(schemas: Schemas): RequestHandler {
  return (req, _res, next) => {
    if (schemas.params) req.params = schemas.params.parse(req.params) as typeof req.params;
    if (schemas.query) {
      // Express 5 exposes req.query as a getter, so shadow it on the instance.
      Object.defineProperty(req, 'query', { value: schemas.query.parse(req.query), enumerable: true });
    }
    if (schemas.body) req.body = schemas.body.parse(req.body);
    next();
  };
}
