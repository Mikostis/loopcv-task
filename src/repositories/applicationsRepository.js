const db = require('../db');

// createRun and createPendingApplications take the transaction client so the run
// and its applications commit together.

async function createRun(client, { id, userId }) {
  await client.query('INSERT INTO apply_runs (id, user_id) VALUES ($1, $2)', [id, userId]);
}

async function createPendingApplications(client, { runId, userId, limit }) {
  // NOT EXISTS picks only jobs this user has not applied to yet, so LIMIT counts new ones.
  // ON CONFLICT is the safety net if two requests for the same user run at the same time.
  // LIMIT NULL means no limit.
  const { rows } = await client.query(
    `INSERT INTO applications (run_id, user_id, job_id)
     SELECT $1, u.id, j.id
     FROM users u
     JOIN jobs j ON j.normalized_title = ANY(u.titles)
                AND (j.city = u.city OR (u.include_remote AND j.is_remote))
     WHERE u.id = $2
       AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.user_id = u.id AND a.job_id = j.id)
     ORDER BY j.posted_at DESC, j.id
     LIMIT $3
     ON CONFLICT (user_id, job_id) DO NOTHING
     RETURNING id`,
    [runId, userId, limit],
  );
  return rows.length;
}

// Worker queries: each one is a single statement, so no transaction is needed.

async function findById(id) {
  const { rows } = await db.query('SELECT id, user_id, status FROM applications WHERE id = $1', [id]);
  return rows[0] || null;
}

async function markSucceeded(id, attempts) {
  await db.query(
    `UPDATE applications SET status = 'succeeded', attempts = $2, last_error = NULL, updated_at = now()
     WHERE id = $1`,
    [id, attempts],
  );
}

// Status stays 'queued' while BullMQ still retries; only the last attempt marks it 'failed'.
async function markAttemptFailed(id, { attempts, lastError, isLastAttempt }) {
  await db.query(
    `UPDATE applications
     SET attempts = $2, last_error = $3, updated_at = now(),
         status = CASE WHEN $4 THEN 'failed' ELSE status END
     WHERE id = $1`,
    [id, attempts, lastError, isLastAttempt],
  );
}

module.exports = { createRun, createPendingApplications, findById, markSucceeded, markAttemptFailed };
