const db = require('../db');

async function upsertPreferences({ id, titles, city, includeRemote }) {
  const { rows } = await db.query(
    `INSERT INTO users (id, titles, city, include_remote) VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET titles = EXCLUDED.titles, city = EXCLUDED.city,
       include_remote = EXCLUDED.include_remote, updated_at = now()
     RETURNING id, titles, city, include_remote, updated_at`,
    [id, titles, city, includeRemote],
  );
  return rows[0];
}

async function findById(id) {
  const { rows } = await db.query(
    'SELECT id, titles, city, include_remote, updated_at FROM users WHERE id = $1',
    [id],
  );
  return rows[0] || null;
}

module.exports = { upsertPreferences, findById };
