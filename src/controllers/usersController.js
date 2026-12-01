const preferencesService = require('../services/preferencesService');
const matchesService = require('../services/matchesService');
const applyRunsService = require('../services/applyRunsService');

async function savePreferences(req, res) {
  const preferences = await preferencesService.savePreferences(req.valid.params.id, req.valid.body);
  res.json(preferences);
}

async function getMatches(req, res) {
  const result = await matchesService.getMatches(req.valid.params.id, req.valid.query);
  res.json(result);
}

// 202: the run is accepted; the applications are processed later in the background.
async function createApplyRun(req, res) {
  const result = await applyRunsService.createApplyRun(req.valid.params.id, req.valid.body);
  res.status(202).json(result);
}

module.exports = { savePreferences, getMatches, createApplyRun };
