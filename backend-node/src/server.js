import { env } from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';
import { closeRedis, getRedisStore } from './config/redis.js';
import { createApp } from './app.js';
import { startScheduler } from './jobs/scheduler.js';
import { logger } from './utils/logger.js';

async function main() {
  await connectDb(env.MONGO_URI);
  logger.info('MongoDB connected');

  await getRedisStore().ping();
  logger.info('Cache/lock store ready', { mode: env.REDIS_MODE });

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info(`CaseVault API listening on port ${env.PORT}`, { env: env.NODE_ENV });
  });

  if (env.ENABLE_CRON_JOBS) {
    startScheduler();
  }

  const shutdown = async (signal) => {
    logger.info(`Received ${signal} — shutting down gracefully`);
    server.close(async () => {
      await closeRedis();
      await disconnectDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('Fatal startup error', { error: err.message });
  process.exit(1);
});
