const IORedis = require('ioredis');
const { Queue } = require('bullmq');
const config = require('./config');
const logger = require('./logger');

// BullMQ requires maxRetriesPerRequest: null so blocking commands are not cut off.
const redis = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null });
// ioredis reconnects by itself; log errors through pino instead of its default stderr dump.
redis.on('error', (err) => logger.error({ err }, 'Redis connection error'));

const QUEUE_NAME = 'applications';
const queue = new Queue(QUEUE_NAME, { connection: redis });
queue.on('error', (err) => logger.error({ err }, 'Queue error'));

module.exports = { redis, queue, QUEUE_NAME };
