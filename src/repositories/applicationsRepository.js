// Both functions take the transaction client so the run and its applications commit together.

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

module.exports = { createRun, createPendingApplications };
