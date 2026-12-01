# AI usage log

Architecture, schema and step plan were designed by me with an AI assistant in chat. Code was generated step by step with Claude Code in VS Code; I reviewed, ran and adjusted every step. Prompts are listed below.

## Step 0–1: skeleton and schema

```
We are building a take-home task for LoopCV, step by step. Do ONLY this step. Do not create files for later steps.

Step 0–1: project skeleton and database schema.

1. Create CLAUDE.md in the project root with exactly this content:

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

2. Create folders: db, shared, ingest, data, tests, src/routes, src/controllers, src/services, src/repositories, src/middleware, src/errors.

3. Run: git init, npm init -y, then
   npm install express pg bullmq ioredis zod pino pino-http
   Set "name": "loopcv-task" and add scripts "start:api": "node src/server.js", "start:worker": "node src/worker.js".

4. Create .gitignore with: node_modules, .env, __pycache__, *.pyc, rejected.jsonl

5. Create AI_LOG.md with a title "# AI usage log" and a short note:
   "Architecture, schema and step plan were designed by me with an AI assistant in chat. Code was generated step by step with Claude Code in VS Code; I reviewed, ran and adjusted every step. Prompts are listed below."
   Then a section "## Step 0–1: skeleton and schema" containing this prompt in a code block.

6. Create db/init.sql with EXACTLY this SQL (do not change it):

CREATE TABLE jobs (
  id               TEXT PRIMARY KEY,
  title_raw        TEXT NOT NULL,
  normalized_title TEXT NOT NULL,
  seniority        TEXT NOT NULL,
  company          TEXT NOT NULL,
  city             TEXT,
  country          TEXT,
  is_remote        BOOLEAN NOT NULL DEFAULT false,
  posted_at        DATE NOT NULL,
  url              TEXT NOT NULL,
  canonical_url    TEXT NOT NULL UNIQUE,
  duplicates_count INT NOT NULL DEFAULT 0
);
CREATE INDEX idx_jobs_match ON jobs (normalized_title, city);
CREATE INDEX idx_jobs_order ON jobs (posted_at DESC, id);

CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  titles         TEXT[] NOT NULL,
  city           TEXT,
  include_remote BOOLEAN NOT NULL DEFAULT true,
  last_served_at TIMESTAMPTZ,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE apply_runs (
  id         UUID PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE applications (
  id         BIGSERIAL PRIMARY KEY,
  run_id     UUID NOT NULL REFERENCES apply_runs(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  job_id     TEXT NOT NULL REFERENCES jobs(id),
  status     TEXT NOT NULL DEFAULT 'pending'
             CHECK (status IN ('pending','queued','succeeded','failed')),
  attempts   INT NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, job_id)
);
CREATE INDEX idx_app_pending ON applications (user_id, id) WHERE status = 'pending';

When done, list the files you created and stop. Do not commit.
```

## Step 2: Docker

```
Now do Step 2: Docker setup. Do ONLY this step.

1. In CLAUDE.md change "Node.js 20" to "Node.js 22".

2. Dockerfile (root) for api and worker: node:22-alpine, WORKDIR /app,
   copy package*.json, npm ci --omit=dev, then copy src/ and shared/.
   No CMD (docker compose sets the command per service).

3. .dockerignore: node_modules, .git, data/rejected.jsonl

4. ingest/requirements.txt: psycopg[binary]==3.2.*
   ingest/Dockerfile: python:3.12-slim, WORKDIR /app, pip install --no-cache-dir -r requirements.txt,
   copy ingest/*.py, shared/ and data/ (build context is the project root).
   CMD ["python", "main.py"]

5. docker-compose.yml with 5 services:
   - postgres: postgres:16-alpine, POSTGRES_USER/PASSWORD/DB = loopcv,
     mount ./db/init.sql to /docker-entrypoint-initdb.d/init.sql, named volume pgdata,
     healthcheck pg_isready -U loopcv.
   - redis: redis:7-alpine, healthcheck redis-cli ping.
   - ingest: build context ".", dockerfile ingest/Dockerfile, env DATABASE_URL,
     depends_on postgres service_healthy, restart "no".
   - api: build ".", command node src/server.js, ports 3000:3000, env DATABASE_URL and REDIS_URL,
     depends_on: postgres service_healthy, redis service_healthy, ingest service_completed_successfully.
   - worker: build ".", command node src/worker.js, same env and depends_on as api.
   DATABASE_URL=postgres://loopcv:loopcv@postgres:5432/loopcv
   REDIS_URL=redis://redis:6379

6. Append to AI_LOG.md a section "## Step 2: Docker" with this prompt in a code block.

Do NOT create main.py, server.js or worker.js yet (later steps).
The shared/ folder is empty: if a COPY of an empty folder would fail, add shared/.gitkeep.
When done, list the files you changed and stop. Do not commit.
```

## Step 3: Ingestion

```
Step 3: Python ingestion. Do ONLY this step. Read CLAUDE.md first.
First inspect data/jobs.json briefly (title noise, location formats, dates, url duplicates) so the rules match the real data.

1. shared/rules.json – the single source of title rules, used later by Node too:
   - noise_patterns: regexes removed from titles, e.g. (m/f/d), (f/m/x), [City], "| Hybrid", "- Remote", "– Remote", "(100% remote)", "- URGENT", "!!!"
   - remote_patterns: regexes that mark a job as remote (checked BEFORE removing noise)
   - seniority: map of words to a level, e.g. jr/junior -> junior, mid/mid-level -> mid, sr/senior -> senior, lead -> lead, principal -> principal
   - default_seniority: "mid"
   - abbreviations: e.g. eng -> engineer, dev -> developer
   - cities: map of known city -> country code (the 6 cities in the data)

2. ingest/normalize.py (pure functions, no DB):
   - normalize_title(raw) -> (normalized_title, seniority, remote_hint):
     lowercase, detect remote, remove noise, remove punctuation like ".", extract and remove the seniority word,
     expand abbreviations, collapse spaces. "Sr. Backend Eng (m/f/d) - Remote" -> ("backend engineer", "senior", True)
   - parse_location(value) -> (city, country, is_remote) or None if invalid.
     Handles "Berlin, DE", "Athens", "Remote (Lisbon)", dict {city, country, lat, lon}; an int is invalid.
   - parse_date(value) -> date or None. Only strict YYYY-MM-DD is valid.
   - canonical_url(url): drop query string and fragment, lowercase host, strip trailing slash.

3. ingest/main.py:
   - load data/jobs.json
   - validate: title and company non-empty strings, valid location, valid date, url present.
     Write rejected records to data/rejected.jsonl with a "reason" field; count rejects per reason.
   - normalize the valid records
   - dedup: sort by posted_at, id. First by canonical_url. Then by key
     company(lowercase) | normalized_title | seniority | city, within DEDUP_WINDOW_DAYS (env, default 3) of the kept record.
     Keep the earliest record, increase its duplicates_count for each merged one. One pass with a dict, O(n log n) for the sort.
   - insert all kept rows in ONE transaction with psycopg executemany:
     INSERT ... ON CONFLICT (canonical_url) DO NOTHING (so running twice is safe).
   - print a short summary: total, rejected per reason, duplicates merged, inserted.
   - read DATABASE_URL from env.

4. docker-compose.yml: for the ingest service add volume ./data:/app/data so rejected.jsonl is visible on the host.

5. Append this prompt to AI_LOG.md under "## Step 3: Ingestion".

Keep it simple: standard library + psycopg only. When done, list the files and stop. Do not commit.
```

## Step 4: API structure

```
Step 4: API structure (no business endpoints yet). Do ONLY this step. Read CLAUDE.md first.

1. src/config.js – all constants from env with defaults:
   PORT 3000, DATABASE_URL, REDIS_URL, MATCHES_DEFAULT_LIMIT 20, MATCHES_MAX_LIMIT 100,
   WORKER_CONCURRENCY 5, MAX_IN_FLIGHT 5, APPLY_MIN_MS 200, APPLY_MAX_MS 800, APPLY_FAIL_RATE 0.1,
   APPLY_ATTEMPTS 3, DISPATCH_INTERVAL_MS 500.

2. src/logger.js – one pino instance.

3. src/db.js – pg Pool from DATABASE_URL. Export query(text, params) and
   withTransaction(fn): BEGIN, run fn(client), COMMIT, ROLLBACK on error, always release the client.

4. src/errors/AppError.js – class AppError extends Error with status and optional details.

5. Middleware in src/middleware/:
   - requestId.js: use incoming x-request-id header or crypto.randomUUID(); set req.id and the response header.
   - validate.js: validate(schema, source) with zod, source = 'body' | 'query' | 'params'.
     On failure throw AppError(400, 'Validation failed', issues).
     IMPORTANT: Express 5 req.query is read-only, so store parsed data in req.valid[source].
   - notFound.js: AppError(404, 'Route not found').
   - errorHandler.js: AppError -> its status; errors that already have err.status (e.g. invalid JSON from express.json) keep it;
     anything else -> 500 with a generic message. Log 5xx with req.log.error, 4xx with req.log.warn.
     Response shape: { error: { message, details?, requestId } }. Never send stack traces to the client.

6. src/routes/index.js – a router with GET /health that runs SELECT 1 and returns { status: 'ok' }.

7. src/app.js – order: requestId -> pino-http (logger, genReqId uses req.id) -> express.json({ limit: '100kb' })
   -> routes -> notFound -> errorHandler. Export the app (no listen here).

8. src/server.js – start the app on config.PORT. On SIGTERM/SIGINT: stop accepting requests, close the pg pool, exit.

9. Append this prompt to AI_LOG.md under "## Step 4: API structure".

Do not create preferences/matches/apply-runs code or worker.js yet. When done, list the files and stop. Do not commit.
```

## Step 5: Preferences and matches

```
Step 5: preferences + matches endpoints. Do ONLY this step. Read CLAUDE.md, ingest/normalize.py and shared/rules.json first.

1. src/normalize.js – port normalize_title from ingest/normalize.py using the SAME shared/rules.json
   (path.join(__dirname, '..', 'shared', 'rules.json')). Same steps, same order, same result.
   Also export normalizeCity(name): case-insensitive lookup in rules.json cities, returns the stored form (e.g. "athens" -> "Athens") or null.
   Quick check: "Sr. Backend Eng (m/f/d) - Remote" must give "backend engineer" in both languages.

2. POST /users/:id/preferences
   - params: id = 1–64 chars, letters/digits/_/-
   - body (zod): titles: array of 1–10 non-empty strings; city: string, optional or null; include_remote: boolean, default true
   - service: normalize each title, remove duplicates; city -> normalizeCity, unknown city -> AppError 400 'Unknown city'
   - repository: upsert in ONE query:
     INSERT INTO users (id, titles, city, include_remote) VALUES ($1,$2,$3,$4)
     ON CONFLICT (id) DO UPDATE SET titles = EXCLUDED.titles, city = EXCLUDED.city,
       include_remote = EXCLUDED.include_remote, updated_at = now()
     RETURNING id, titles, city, include_remote, updated_at
   - response 200 with the stored preferences (so the client sees the normalized titles).

3. GET /users/:id/matches?page=1&limit=20
   - query (zod, coerce numbers): page >= 1 default 1; limit 1..config.MATCHES_MAX_LIMIT default config.MATCHES_DEFAULT_LIMIT
   - service: load preferences; if none -> AppError 404 'Preferences not found for this user'
   - then run TWO queries in parallel (Promise.all), both in jobsRepository:
     count:  SELECT count(*)::int AS total FROM jobs
             WHERE normalized_title = ANY($1) AND (city = $2 OR ($3 AND is_remote))
     page:   SELECT id, title_raw, normalized_title, seniority, company, city, country, is_remote, posted_at, url
             FROM jobs WHERE <same filter> ORDER BY posted_at DESC, id LIMIT $4 OFFSET $5
   - response: { page, limit, total, totalPages, items }

4. Layers: src/routes/users.js (routes + zod schemas), src/controllers/usersController.js,
   src/services/preferencesService.js, src/services/matchesService.js,
   src/repositories/usersRepository.js, src/repositories/jobsRepository.js. Mount the router in src/routes/index.js.
   Use validate() and req.valid from step 4. No SQL outside repositories.

5. Append this prompt to AI_LOG.md under "## Step 5: Preferences and matches".

Do not create apply-runs, queue or worker code yet. When done, list the files and stop. Do not commit.
```

## Step 6: Apply-runs

```
Step 6: POST /users/:id/apply-runs. Do ONLY this step. Read CLAUDE.md first.
The API only writes rows with status 'pending'. It does NOT touch Redis/BullMQ (a dispatcher does that in the next step).

1. Route: POST /users/:id/apply-runs
   - params: same id rules as preferences
   - body (zod, optional): { limit?: integer 1..1000 } – max number of NEW applications in this run; no limit = all new matches

2. Service (src/services/applyRunsService.js):
   - load preferences; none -> AppError 404 'Preferences not found for this user'
   - inside db.withTransaction:
     a) INSERT INTO apply_runs (id, user_id) VALUES ($1, $2) with id = crypto.randomUUID()
     b) ONE query that creates all applications:
        INSERT INTO applications (run_id, user_id, job_id)
        SELECT $1, u.id, j.id
        FROM users u
        JOIN jobs j ON j.normalized_title = ANY(u.titles)
                   AND (j.city = u.city OR (u.include_remote AND j.is_remote))
        WHERE u.id = $2
          AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.user_id = u.id AND a.job_id = j.id)
        ORDER BY j.posted_at DESC, j.id
        LIMIT $3            -- NULL means no limit
        ON CONFLICT (user_id, job_id) DO NOTHING
        RETURNING id
   - response 202: { runId, enqueued: <number of inserted rows> }
   Comment in code: NOT EXISTS picks only new jobs (so LIMIT counts new ones);
   ON CONFLICT is the safety net if two requests run at the same time.

3. Layers: add route in src/routes/users.js, handler in usersController.js,
   src/services/applyRunsService.js, src/repositories/applicationsRepository.js (both queries take the transaction client).

4. Append this prompt to AI_LOG.md under "## Step 6: Apply-runs".

Do not create queue, dispatcher or worker code yet. When done, list the files and stop. Do not commit.
```

## Step 7: Fair queueing

```
Step 7: fair queueing – dispatcher + BullMQ worker. Do ONLY this step. Read CLAUDE.md first.

Idea: the DB is the source of truth. The API writes 'pending' rows. A dispatcher moves them to BullMQ
in round-robin order between users, keeping at most config.MAX_IN_FLIGHT jobs in the queue.
So a user with 500 pending never blocks a user with 5.

1. src/queue.js – ioredis connection from REDIS_URL (maxRetriesPerRequest: null, required by BullMQ)
   and one BullMQ Queue named 'applications'. Export both.

2. src/repositories/dispatchRepository.js (all SQL here, functions take a transaction client):
   - pickNextUser: the user who waited longest and has pending work:
     SELECT u.id FROM users u
     WHERE EXISTS (SELECT 1 FROM applications a WHERE a.user_id = u.id AND a.status = 'pending')
     ORDER BY u.last_served_at NULLS FIRST, u.id
     LIMIT 1 FOR UPDATE SKIP LOCKED
   - pickOldestPending(userId): SELECT id FROM applications WHERE user_id = $1 AND status = 'pending'
     ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED   (uses the partial index)
   - markQueued(id), touchUser(userId): last_served_at = now()
   - resetQueuedToPending(): used once on startup (recovery, see 4)

3. src/dispatcher.js – a loop (async, setTimeout every config.DISPATCH_INTERVAL_MS, no overlapping ticks):
   - inFlight = waiting + active + delayed counts from the BullMQ queue
   - for each free slot (MAX_IN_FLIGHT - inFlight): in ONE transaction pick user -> pick his oldest pending
     -> markQueued -> touchUser -> COMMIT; then queue.add('apply', { applicationId },
     { jobId: 'app-' + id, attempts: config.APPLY_ATTEMPTS, backoff: { type: 'exponential', delay: 1000 },
       removeOnComplete: true, removeOnFail: 1000 })
   - stop when nothing is pending. Log each dispatch: applicationId, userId.
   Comment: queue.add happens AFTER commit; jobId 'app-<id>' makes a second add of the same application a no-op.

4. src/worker.js – entry point (node src/worker.js):
   - on startup: resetQueuedToPending() – recovers rows stuck in 'queued' if we crashed between COMMIT and queue.add
     (safe because of the jobId dedup). Add a comment explaining this.
   - start the dispatcher loop
   - BullMQ Worker on 'applications' with concurrency config.WORKER_CONCURRENCY. Processor:
     load the application; if already 'succeeded' -> skip (idempotent).
     Simulate the apply: wait random APPLY_MIN_MS..APPLY_MAX_MS, fail with probability APPLY_FAIL_RATE
     (throw Error('Simulated apply failure')).
     On success: status 'succeeded', attempts = job.attemptsMade + 1.
     On error: save attempts and last_error; if this was the last attempt, status 'failed'; rethrow so BullMQ retries.
     Log result with applicationId, userId, attempt, durationMs.
   - graceful shutdown on SIGTERM/SIGINT: stop the dispatcher loop, await worker.close() (lets active jobs finish),
     close queue, redis and the pg pool.
   SQL for the worker goes in applicationsRepository.js.

5. Append this prompt to AI_LOG.md under "## Step 7: Fair queueing".

When done, list the files and stop. Do not commit.
```

## Step 8: Tests

```
Step 8: API tests as a Thunder Client collection. Do ONLY this step. Read CLAUDE.md first.

I exported my existing Thunder Client collection to tests/ (thunder-collection_LoopCV.json or similar).
Read it to learn the exact Thunder Client format (requests, body, tests). Keep my existing requests.

Create tests/thunder-collection_LoopCV.json (overwrite the export) with these 10 requests IN THIS ORDER,
reusing my existing requests where they match and adding the missing ones. Base URL http://localhost:3000.
Each request has tests in Thunder Client format (response code + json query checks):

1. GET /health -> 200, json.status = "ok"
2. POST /users/u1/preferences {"titles":["Sr. Backend Eng"],"city":"athens","include_remote":true}
   -> 200, json.titles[0] = "backend engineer", json.city = "Athens"
3. POST /users/u1/preferences {"titles":[]} -> 400
4. POST /users/u1/preferences {"titles":["Backend Engineer"],"city":"Paris"} -> 400
5. GET /users/u1/matches?page=1&limit=5 -> 200, json.page = 1, json.limit = 5
6. GET /users/u1/matches?limit=1000 -> 400
7. GET /users/nobody/matches -> 404
8. POST /users/u1/apply-runs (no body) -> 202
9. POST /users/u1/apply-runs (no body, again) -> 202, json.enqueued = 0   (idempotency)
10. GET /nope -> 404

Tests must pass when the collection is run many times in a row (that is why 8 only checks the status).
Remove any old requests that are not in this list, so the collection is exactly these 10.

Then run the same 10 checks yourself against the running API (curl) and tell me they pass.
Append this prompt to AI_LOG.md under "## Step 8: Tests". When done, stop. Do not commit.
```

Follow-up prompt (command-line runner):

```
Move run-collection.js from the scratchpad into tests/run-collection.js.
Keep it short and readable (no extra libraries): it reads tests/thunder-collection_LoopCV.json,
runs the requests in order against BASE_URL (default http://localhost:3000), checks the tests,
prints one line per request (pass/fail) and exits with code 1 if any check fails.
Add "test": "node tests/run-collection.js" to package.json scripts.
Append this prompt to AI_LOG.md under the Step 8 section. Do not commit.
```

Follow-up prompt (switch to Postman format + newman):

```
The Thunder Client import failed: "No matching import provider found".
Thunder Client imports Postman 2.1.0, so switch the tests to that format.

1. Create tests/loopcv.postman_collection.json in Postman Collection v2.1.0 format
   (info.schema = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"),
   with a collection variable baseUrl = http://localhost:3000 and the same 10 requests IN THIS ORDER.
   Each request has a "test" event script with pm.test assertions:
   1. GET {{baseUrl}}/health -> 200, json.status = "ok"
   2. POST {{baseUrl}}/users/u1/preferences {"titles":["Sr. Backend Eng"],"city":"athens","include_remote":true}
      -> 200, titles[0] = "backend engineer", city = "Athens"
   3. POST {{baseUrl}}/users/u1/preferences {"titles":[]} -> 400
   4. POST {{baseUrl}}/users/u1/preferences {"titles":["Backend Engineer"],"city":"Paris"} -> 400
   5. GET {{baseUrl}}/users/u1/matches?page=1&limit=5 -> 200, page = 1, limit = 5, items.length <= 5
   6. GET {{baseUrl}}/users/u1/matches?limit=1000 -> 400
   7. GET {{baseUrl}}/users/nobody/matches -> 404
   8. POST {{baseUrl}}/users/u1/apply-runs (no body) -> 202
   9. POST {{baseUrl}}/users/u1/apply-runs (again) -> 202, enqueued = 0   (idempotency)
   10. GET {{baseUrl}}/nope -> 404
   All JSON bodies need header Content-Type: application/json. Tests must pass when run many times in a row.

2. npm install --save-dev newman
   Set package.json script "test": "newman run tests/loopcv.postman_collection.json"

3. Delete tests/thunder-collection_LoopCV.json and tests/run-collection.js (replaced by the above).

4. Run npm test against the running API and show me the result (must be 10 requests, all assertions passing).

5. Append this prompt to AI_LOG.md under the Step 8 section. Do not commit.
```

## Step 9: Code comments

```
Add a FEW comments for a live code walkthrough. Do NOT change any behavior.
At most 10 comments in total across the whole project, 1–2 lines each, English, explaining WHY (never what).
Only at these decision points (skip any that already have a good comment):
- app.js: why the middleware order matters
- validate.js: Express 5 req.query is read-only, so parsed data goes to req.valid
- db.js: posted_at returned as string (timezone safety)
- matches: 3 constant queries, no N+1; ORDER BY with id for stable pagination
- apply-runs: NOT EXISTS picks only new jobs; ON CONFLICT is the safety net for concurrent requests; 202 because work is async
- dispatcher: round robin by last_served_at with a small queue; FOR UPDATE SKIP LOCKED; queue.add after COMMIT + jobId dedup
- worker startup: recovery of rows stuck in 'queued'
- ingest dedup: sort first, then one pass with a dict -> O(n log n)
No file header comments, no comments on obvious code. Run npm test after to prove nothing changed.
Append this prompt to AI_LOG.md under "## Step 9: Code comments". List the comments you added (file + one line). Do not commit.
```

## Step 10: README

```
Step 10: README. Read CLAUDE.md, AI_LOG.md, docker-compose.yml, db/init.sql and the code first.
Write README.md in English: clear, honest, not too long (it should look like one day of work).

Sections:
1. What it is – 2–3 lines.
2. How to run – docker compose up --build; API on http://localhost:3000; reset with docker compose down -v.
3. Endpoints – the 3 endpoints + /health with one curl example and a short response example each.
4. Architecture – a small ASCII diagram: jobs.json -> ingest (Python) -> Postgres <- API (Express) ; Postgres -> dispatcher -> BullMQ/Redis -> worker.
   Why Python for ingest (LoopCV's data processing is Python) and Node for API/worker; shared/rules.json keeps normalization identical
   (verified: 0 differences on all 4,972 titles).
5. Code walkthrough – a table: file -> responsibility -> key decision inside (one line each), for the main files in src/ and ingest/.
6. Ingestion – validate -> normalize -> dedup -> batch insert. Real numbers: 5,000 records = 160 rejected (66 no title, 35 no company,
   33 bad location, 26 bad date) + 993 duplicates merged + 3,847 unique. Dedup rules and window. Idempotent (second run inserts 0).
7. Design decisions – Postgres as source of truth; constraints for idempotency (UNIQUE(user_id, job_id), canonical_url);
   layers routes/controllers/services/repositories; no N+1 (matches = 3 queries, apply-run = one INSERT ... SELECT); indexes and which query uses each.
8. Fair queueing – round robin by users.last_served_at, small queue (MAX_IN_FLIGHT), FOR UPDATE SKIP LOCKED, jobId dedup,
   retries with exponential backoff, startup recovery of 'queued' rows. Evidence: heavy user 686 vs light user 5 ->
   dispatch order heavy, light, heavy, light...; light finished in ~4s while heavy still had 657 pending.
9. Tests – npm install && npm test (newman, Postman collection, 10 requests, 17 assertions, re-runnable). Also importable in Thunder Client / Postman.
10. Trade-offs and next steps – OFFSET vs cursor pagination; outbox pattern instead of startup recovery; Idempotency-Key header;
    radius filter (lat/lon + haversine or PostGIS); unit tests for normalize; metrics/Bull Board; weighted fairness for paid users.
11. AI usage – short and honest: design and plan discussed with an AI assistant; code generated step by step with Claude Code;
    I reviewed, ran and tested every step; full prompts in AI_LOG.md.

Append this prompt to AI_LOG.md under "## Step 10: README". Do not commit.
```
