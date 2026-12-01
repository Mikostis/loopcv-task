const db = require('../db');

async function ping() {
  await db.query('SELECT 1');
}

module.exports = { ping };
