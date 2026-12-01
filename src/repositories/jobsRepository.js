const db = require('../db');

// A job matches when its title is one of the user's titles and it is in the user's city,
// or it is remote and the user accepts remote. Uses idx_jobs_match / idx_jobs_order.
const MATCH_FILTER = 'normalized_title = ANY($1) AND (city = $2 OR ($3 AND is_remote))';

async function countMatches({ titles, city, includeRemote }) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS total FROM jobs WHERE ${MATCH_FILTER}`,
    [titles, city, includeRemote],
  );
  return rows[0].total;
}

// id breaks ties between jobs with the same posted_at, so pages never repeat or skip a job.
async function findMatches({ titles, city, includeRemote, limit, offset }) {
  const { rows } = await db.query(
    `SELECT id, title_raw, normalized_title, seniority, company, city, country, is_remote, posted_at, url
     FROM jobs WHERE ${MATCH_FILTER}
     ORDER BY posted_at DESC, id
     LIMIT $4 OFFSET $5`,
    [titles, city, includeRemote, limit, offset],
  );
  return rows;
}

module.exports = { countMatches, findMatches };
