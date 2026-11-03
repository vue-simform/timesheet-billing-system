import type { IncomingMessage, ServerResponse } from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { logger } from './lib/logger';
import { apiRouter } from './routes';
import { genReqId } from './middleware/requestId';
import { apiLimiter } from './middleware/rateLimit';
import { originCheck } from './middleware/originCheck';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';

function customLogLevel(_req: IncomingMessage, res: ServerResponse, err?: Error) {
  if (err || res.statusCode >= 500) return 'error';
  if (res.statusCode >= 400) return 'warn';
  return 'info';
}

export function createApp() {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true, maxAge: 600 }));
  app.use(
    pinoHttp({
      logger,
      genReqId,
      customLogLevel,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use('/api', apiLimiter, originCheck, apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
