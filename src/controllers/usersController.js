const preferencesService = require('../services/preferencesService');
const matchesService = require('../services/matchesService');

async function savePreferences(req, res) {
  const preferences = await preferencesService.savePreferences(req.valid.params.id, req.valid.body);
  res.json(preferences);
}

async function getMatches(req, res) {
  const result = await matchesService.getMatches(req.valid.params.id, req.valid.query);
  res.json(result);
}

module.exports = { savePreferences, getMatches };
