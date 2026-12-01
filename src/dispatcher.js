const config = require('./config');
const db = require('./db');
const logger = require('./logger');
const { queue } = require('./queue');
const dispatchRepository = require('./repositories/dispatchRepository');

// The DB is the source of truth. The dispatcher feeds BullMQ one application at a time,
// round-robin between users, with at most MAX_IN_FLIGHT jobs in the queue.
// So a user with 500 pending applications never blocks a user with 5.

// Claims the next application in one transaction; returns null when nothing is pending.
function claimNext() {
  return db.withTransaction(async (client) => {
    const userId = await dispatchRepository.pickNextUser(client);
    if (!userId) return null;
    const applicationId = await dispatchRepository.pickOldestPending(client, userId);
    if (!applicationId) return null;
    await dispatchRepository.markQueued(client, applicationId);
    await dispatchRepository.touchUser(client, userId);
    return { applicationId, userId };
  });
}

async function dispatchOnce() {
  const counts = await queue.getJobCounts('waiting', 'active', 'delayed');
  const inFlight = counts.waiting + counts.active + counts.delayed;
  const freeSlots = config.MAX_IN_FLIGHT - inFlight;

  for (let i = 0; i < freeSlots; i += 1) {
    const claimed = await claimNext();
    if (!claimed) return;

    // queue.add runs AFTER the commit, so the worker never sees a row that is not 'queued' yet.
    // jobId 'app-<id>' makes a second add of the same application a no-op (safe recovery).
    try {
      await queue.add('apply', { applicationId: claimed.applicationId }, {
        jobId: `app-${claimed.applicationId}`,
        attempts: config.APPLY_ATTEMPTS,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: true,
        removeOnFail: 1000,
      });
    } catch (err) {
      // Put it back so it is not stuck in 'queued' until the next restart.
      await dispatchRepository.markPending(db, claimed.applicationId);
      throw err;
    }
    logger.info(claimed, 'Dispatched application');
  }
}

function startDispatcher() {
  let timer = null;
  let running = null;
  let stopped = false;

  // setTimeout after each tick finishes, so ticks never overlap.
  async function tick() {
    running = dispatchOnce().catch((err) => logger.error({ err }, 'Dispatch tick failed'));
    await running;
    running = null;
    if (!stopped) timer = setTimeout(tick, config.DISPATCH_INTERVAL_MS);
  }

  tick();

  return async function stop() {
    stopped = true;
    clearTimeout(timer);
    if (running) await running;
  };
}

module.exports = { startDispatcher };
