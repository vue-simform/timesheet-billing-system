import { PrismaClient } from '@prisma/client';
import { env } from '../config/env';
import { logger } from './logger';

// One shared client (and connection pool) for the whole process.
// Pool size is set via `connection_limit` in DATABASE_URL.
export const prisma = new PrismaClient({
  log: [
    { emit: 'event', level: 'query' },
    { emit: 'event', level: 'warn' },
    { emit: 'event', level: 'error' },
  ],
});

// Log only slow query text + duration; params may contain personal data.
prisma.$on('query', (e) => {
  if (e.duration >= env.SLOW_QUERY_MS) {
    logger.warn({ durationMs: e.duration, query: e.query }, 'Slow query');
  }
});
prisma.$on('warn', (e) => logger.warn({ prisma: e.message }, 'Prisma warning'));
prisma.$on('error', (e) => logger.error({ prisma: e.message }, 'Prisma error'));
