const healthRepository = require('../repositories/healthRepository');

// A failing db query rejects here and Express 5 forwards it to the errorHandler (500).
async function health(req, res) {
  await healthRepository.ping();
  res.json({ status: 'ok' });
}

module.exports = { health };
