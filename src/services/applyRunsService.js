const crypto = require('crypto');
const AppError = require('../errors/AppError');
const db = require('../db');
const usersRepository = require('../repositories/usersRepository');
const applicationsRepository = require('../repositories/applicationsRepository');

// Only writes 'pending' rows; a separate dispatcher moves them to the queue,
// so the API stays fast and does not depend on Redis being up.
async function createApplyRun(userId, { limit } = {}) {
  const user = await usersRepository.findById(userId);
  if (!user) throw new AppError(404, 'Preferences not found for this user');

  const runId = crypto.randomUUID();
  const enqueued = await db.withTransaction(async (client) => {
    await applicationsRepository.createRun(client, { id: runId, userId });
    return applicationsRepository.createPendingApplications(client, { runId, userId, limit: limit ?? null });
  });

  return { runId, enqueued };
}

module.exports = { createApplyRun };
