import { env, usingPlaceholderSecret } from './config/env';
import { createApp } from './app';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}`);
  if (usingPlaceholderSecret) {
    logger.warn('JWT_SECRET is the .env.example placeholder; generate one with: openssl rand -hex 32');
  }
});

// Slow-client protection; keep-alive must outlive nginx's upstream keep-alive.
server.requestTimeout = 30_000;
server.headersTimeout = 66_000;
server.keepAliveTimeout = 65_000;

let shuttingDown = false;

function shutdown(signal: string, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, draining connections`);

  // Force-exit if in-flight requests don't finish in time.
  setTimeout(() => process.exit(1), 10_000).unref();

  server.close(async () => {
    await prisma.$disconnect();
    process.exit(exitCode);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  shutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  shutdown('uncaughtException', 1);
});
