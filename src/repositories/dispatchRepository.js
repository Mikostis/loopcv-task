// Functions take a transaction client (or db for one-off queries).
// FOR UPDATE SKIP LOCKED keeps two dispatchers from picking the same row.

// The user who waited longest and still has pending work: this is the round-robin.
async function pickNextUser(client) {
  const { rows } = await client.query(
    `SELECT u.id FROM users u
     WHERE EXISTS (SELECT 1 FROM applications a WHERE a.user_id = u.id AND a.status = 'pending')
     ORDER BY u.last_served_at NULLS FIRST, u.id
     LIMIT 1 FOR UPDATE SKIP LOCKED`,
  );
  return rows[0] ? rows[0].id : null;
}

// Uses the partial index idx_app_pending (user_id, id) WHERE status = 'pending'.
async function pickOldestPending(client, userId) {
  const { rows } = await client.query(
    `SELECT id FROM applications WHERE user_id = $1 AND status = 'pending'
     ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`,
    [userId],
  );
  return rows[0] ? rows[0].id : null;
}

async function markQueued(client, id) {
  await client.query(
    "UPDATE applications SET status = 'queued', updated_at = now() WHERE id = $1",
    [id],
  );
}

// Back to pending only if still queued, so a row the worker already finished is not touched.
async function markPending(client, id) {
  await client.query(
    "UPDATE applications SET status = 'pending', updated_at = now() WHERE id = $1 AND status = 'queued'",
    [id],
  );
}

async function touchUser(client, userId) {
  await client.query('UPDATE users SET last_served_at = now() WHERE id = $1', [userId]);
}

async function resetQueuedToPending(client) {
  const { rowCount } = await client.query(
    "UPDATE applications SET status = 'pending', updated_at = now() WHERE status = 'queued'",
  );
  return rowCount;
}

module.exports = { pickNextUser, pickOldestPending, markQueued, markPending, touchUser, resetQueuedToPending };
