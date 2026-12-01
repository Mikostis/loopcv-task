# LoopCV take-home – rules for the agent
Stack: Python 3.12 ingestion (psycopg 3), Node.js 20 API + worker (express, pg, bullmq, ioredis, zod, pino, pino-http), PostgreSQL 16, Redis 7, docker compose.
- Work one step at a time. Never create files for future steps.
- Keep code simple and readable, as if written in one day by one developer. Short comments that explain WHY, not what.
- Node uses CommonJS (require/module.exports). No TypeScript, no ORM.
- Layers: routes -> controllers -> services -> repositories. SQL lives ONLY in repositories. Always parameterized queries ($1, $2).
- All constants (limits, concurrency, delays) live in src/config.js and come from env vars with defaults.
- Errors: throw AppError(status, message); one central errorHandler middleware. Logging only via pino, never console.log.
- No N+1 queries: fetch related data with one JOIN or one batch query.
- Title normalization rules live in shared/rules.json and are used by BOTH Python and Node.
- Input data: data/jobs.json (5,000 records, some invalid, many duplicates).
