// Every tunable value lives here so behaviour can change through env vars without code edits.
function num(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (Number.isNaN(value)) throw new Error(`Env var ${name} must be a number, got "${raw}"`);
  return value;
}

module.exports = {
  PORT: num('PORT', 3000),
  LOG_LEVEL: process.env.LOG_LEVEL || 'info',
  DATABASE_URL: process.env.DATABASE_URL || 'postgres://loopcv:loopcv@localhost:5432/loopcv',
  REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',

  MATCHES_DEFAULT_LIMIT: num('MATCHES_DEFAULT_LIMIT', 20),
  MATCHES_MAX_LIMIT: num('MATCHES_MAX_LIMIT', 100),

  WORKER_CONCURRENCY: num('WORKER_CONCURRENCY', 5),
  MAX_IN_FLIGHT: num('MAX_IN_FLIGHT', 5),
  APPLY_MIN_MS: num('APPLY_MIN_MS', 200),
  APPLY_MAX_MS: num('APPLY_MAX_MS', 800),
  APPLY_FAIL_RATE: num('APPLY_FAIL_RATE', 0.1),
  APPLY_ATTEMPTS: num('APPLY_ATTEMPTS', 3),
  DISPATCH_INTERVAL_MS: num('DISPATCH_INTERVAL_MS', 500),
};
