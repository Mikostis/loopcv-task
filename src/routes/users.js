const express = require('express');
const { z } = require('zod');
const config = require('../config');
const validate = require('../middleware/validate');
const usersController = require('../controllers/usersController');

const router = express.Router();

const userParams = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'id must be 1-64 letters, digits, _ or -'),
});

const preferencesBody = z.object({
  titles: z.array(z.string().trim().min(1)).min(1).max(10),
  city: z.string().nullable().optional(),
  include_remote: z.boolean().default(true),
});

const matchesQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(config.MATCHES_MAX_LIMIT).default(config.MATCHES_DEFAULT_LIMIT),
});

// Body is optional: no body or no limit means "apply to all new matches".
const applyRunBody = z
  .object({
    limit: z.number().int().min(1).max(1000).optional(),
  })
  .default({});

router.post(
  '/users/:id/preferences',
  validate(userParams, 'params'),
  validate(preferencesBody, 'body'),
  usersController.savePreferences,
);

router.get(
  '/users/:id/matches',
  validate(userParams, 'params'),
  validate(matchesQuery, 'query'),
  usersController.getMatches,
);

router.post(
  '/users/:id/apply-runs',
  validate(userParams, 'params'),
  validate(applyRunBody, 'body'),
  usersController.createApplyRun,
);

module.exports = router;
