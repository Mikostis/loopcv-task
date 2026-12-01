const { Pool, types } = require('pg');
const config = require('./config');
const logger = require('./logger');

// Return DATE columns as 'YYYY-MM-DD' strings; a JS Date would shift with the server timezone.
const DATE_OID = 1082;
types.setTypeParser(DATE_OID, (value) => value);

const pool = new Pool({ connectionString: config.DATABASE_URL });

// An idle client can fail (e.g. db restart); without this listener it would crash the process.
pool.on('error', (err) => logger.error({ err }, 'Idle pg client error'));

function query(text, params) {
  return pool.query(text, params);
}

async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    // A failed ROLLBACK must not hide the original error.
    await client.query('ROLLBACK').catch((rollbackErr) => logger.error({ err: rollbackErr }, 'Rollback failed'));
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTransaction };
