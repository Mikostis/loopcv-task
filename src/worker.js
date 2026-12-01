const { Worker } = require('bullmq');
const config = require('./config');
const db = require('./db');
const logger = require('./logger');
const { redis, queue, QUEUE_NAME } = require('./queue');
const { startDispatcher } = require('./dispatcher');
const applicationsRepository = require('./repositories/applicationsRepository');
const dispatchRepository = require('./repositories/dispatchRepository');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Stand-in for the real apply call to a job board: random latency and random failures.
async function simulateApply() {
  const ms = config.APPLY_MIN_MS + Math.random() * (config.APPLY_MAX_MS - config.APPLY_MIN_MS);
  await sleep(ms);
  if (Math.random() < config.APPLY_FAIL_RATE) throw new Error('Simulated apply failure');
}

async function processApplication(job) {
  const { applicationId } = job.data;
  const attempt = job.attemptsMade + 1;

  const application = await applicationsRepository.findById(applicationId);
  if (!application) {
    logger.warn({ applicationId }, 'Application not found, skipping');
    return;
  }
  const log = logger.child({ applicationId, userId: application.user_id, attempt });

  // A job can run twice (retry after a crash, recovery re-add), so never apply twice.
  if (application.status === 'succeeded') {
    log.info('Already succeeded, skipping');
    return;
  }

  const started = Date.now();
  try {
    await simulateApply();
  } catch (err) {
    const isLastAttempt = attempt >= (job.opts.attempts || 1);
    await applicationsRepository.markAttemptFailed(applicationId, {
      attempts: attempt,
      lastError: err.message,
      isLastAttempt,
    });
    log.warn({ durationMs: Date.now() - started, err: err.message, isLastAttempt }, 'Apply failed');
    throw err; // BullMQ retries with backoff until attempts run out
  }

  await applicationsRepository.markSucceeded(applicationId, attempt);
  log.info({ durationMs: Date.now() - started }, 'Apply succeeded');
}

async function main() {
  // If we crashed between COMMIT and queue.add, rows stay 'queued' with no BullMQ job.
  // Putting all 'queued' rows back to 'pending' lets the dispatcher send them again.
  // Rows that still have a job in Redis are safe: the same jobId 'app-<id>' makes the re-add a no-op.
  const recovered = await dispatchRepository.resetQueuedToPending(db);
  logger.info({ recovered }, 'Reset queued applications to pending');

  const stopDispatcher = startDispatcher();

  const worker = new Worker(QUEUE_NAME, processApplication, {
    connection: redis,
    concurrency: config.WORKER_CONCURRENCY,
  });
  worker.on('error', (err) => logger.error({ err }, 'Worker error'));
  logger.info({ concurrency: config.WORKER_CONCURRENCY, maxInFlight: config.MAX_IN_FLIGHT }, 'Worker started');

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    try {
      await stopDispatcher();
      await worker.close(); // waits for active jobs to finish
      await queue.close();
      await redis.quit();
      await db.pool.end();
      logger.info('Shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error({ err }, 'Worker failed to start');
  process.exit(1);
});
