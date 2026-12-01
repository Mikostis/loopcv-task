# LoopCV take-home – job matching and fair auto-apply

This service loads 5,000 raw job postings, cleans them and removes duplicates. It then exposes an API where a user saves preferences, browses matching jobs and starts an "apply run". A background worker processes the applications fairly between users, so a user with hundreds of applications never blocks a user with a few.

## How to run

```bash
docker compose up --build
```

- Postgres starts first and runs `db/init.sql`.
- The `ingest` container loads `data/jobs.json` and exits.
- `api` and `worker` start after ingest succeeds.
- The API listens on **http://localhost:3000**.
- Rejected input records are written to `data/rejected.jsonl`.

To reset everything, including the database volume: `docker compose down -v`.

All limits and delays (page size, concurrency, in-flight jobs, fail rate, retries) are env vars with defaults in `src/config.js`.

## Endpoints

**Health**

```bash
curl localhost:3000/health
# {"status":"ok"}
```

**Save preferences.** Titles and city are normalized with the same rules used for the jobs.

```bash
curl -X POST localhost:3000/users/u1/preferences \
  -H 'content-type: application/json' \
  -d '{"titles":["Sr. Backend Eng"],"city":"athens","include_remote":true}'
# {"id":"u1","titles":["backend engineer"],"city":"Athens","include_remote":true,"updated_at":"2026-12-01T12:59:50.499Z"}
```

**Matches.** Paginated, newest first. `limit` is at most 100.

```bash
curl 'localhost:3000/users/u1/matches?page=1&limit=1'
# {"page":1,"limit":1,"total":152,"totalPages":152,"items":[{"id":"f8997ba4-...","title_raw":"Lead Backend Engineer - Remote",
#   "normalized_title":"backend engineer","seniority":"lead","company":"Vandelay Tech","city":"Lisbon","country":"PT",
#   "is_remote":true,"posted_at":"2026-10-31","url":"https://jobs.example.com/2668b585b4"}]}
```

**Start an apply run.** The body is optional; `{"limit": n}` caps the number of new applications. The API only writes `pending` rows and answers `202 Accepted`, because the work is done later by the worker. Running it again only adds jobs the user has not applied to yet.

```bash
curl -X POST localhost:3000/users/u1/apply-runs
# {"runId":"7be101ae-5d46-4665-96e7-61ece3abd818","enqueued":152}
```

Errors always have the same shape and never include stack traces:

```json
{"error":{"message":"Validation failed","requestId":"...","details":[{"path":"limit","message":"Too big: expected number to be <=100"}]}}
```

## Architecture

```
data/jobs.json ──► ingest (Python) ──► PostgreSQL ◄── API (Express)
                                          │
                                          ▼
                                     dispatcher ──► BullMQ / Redis ──► worker
                                     (inside the worker process)
```

- **Python for ingestion.** LoopCV's data processing is in Python, and the job is a simple batch script.
- **Node for the API and worker.** It fits Express and BullMQ.
- **Shared rules.** Title noise patterns, seniority words, abbreviations and known cities live in **`shared/rules.json`**. Both languages read this one file. I compared the Python and Node normalizers on all 4,967 titles in the data plus a few edge cases, and there were 0 differences.

## Code walkthrough

| File | Responsibility | Key decision inside |
|---|---|---|
| `shared/rules.json` | Title and city rules | Regexes work in both Python `re` and JS `RegExp`, and run on the lowercased title |
| `ingest/normalize.py` | Pure normalization functions | Remote is detected *before* noise like "- Remote" is removed |
| `ingest/main.py` | Validate, normalize, dedup, insert | Sort once, then one dict pass (O(n log n)); one transaction with `ON CONFLICT DO NOTHING` |
| `src/normalize.js` | Node port of `normalize_title` | Same rules file, same steps, same order |
| `src/config.js` | All constants | Env vars with defaults; a non-numeric value fails at startup |
| `src/db.js` | pg pool, `withTransaction` | `DATE` returned as `YYYY-MM-DD` string, so no timezone shift |
| `src/app.js` | Middleware chain | requestId → pino-http → json → routes → notFound → errorHandler |
| `src/middleware/validate.js` | zod validation | Express 5 `req.query` is read-only, so parsed data goes to `req.valid` |
| `src/middleware/errorHandler.js` | One place for errors | `AppError` keeps its status, unknown errors become a generic 500 |
| `src/routes/users.js` | Routes and zod schemas | Validation happens before any controller code |
| `src/services/matchesService.js` | Matches | Count and page queries run in parallel |
| `src/services/applyRunsService.js` | Apply runs | Run and applications are created in one transaction |
| `src/repositories/*.js` | All SQL | Parameterized queries only; no SQL anywhere else |
| `src/dispatcher.js` | DB → BullMQ, fairly | Round robin; `queue.add` only after COMMIT |
| `src/worker.js` | Process applications | Skips rows that already succeeded; on startup, resets rows stuck in `queued` |

## Ingestion

The pipeline is validate → normalize → dedup → batch insert.

- **Validate.** Title and company must be non-empty strings. The location must parse: `"Berlin, DE"`, `"Athens"`, `"Remote (Lisbon)"` or `{city, country, lat, lon}`. The date must be a strict, real `YYYY-MM-DD`, so `"yesterday"` and `"2026-13-45"` are rejected. The url must be present. Each rejected record goes to `data/rejected.jsonl` with a `reason`.
- **Normalize.** `"Sr. Backend Eng (m/f/d) - Remote"` becomes `backend engineer`, seniority `senior`, remote `true`.
- **Dedup.** Records are sorted by `(posted_at, id)`, so the earliest one is kept. A record is a duplicate if:
  1. it has the same canonical URL (query string and fragment dropped, host lowercased, trailing slash stripped), or
  2. it has the same `company | normalized_title | seniority | city` within `DEDUP_WINDOW_DAYS` (default 3) of the kept record.

  Each merged duplicate adds 1 to the kept record's `duplicates_count`.
- **Insert.** All rows go in one transaction with `executemany` and `ON CONFLICT (canonical_url) DO NOTHING`.

**Result**

| | Records |
|---|---|
| Input | 5,000 |
| Rejected | 160 (66 no title, 35 no company, 33 bad location, 26 bad date) |
| Duplicates merged | 993 |
| Unique jobs inserted | 3,847 |

Running ingestion a second time inserts 0 rows.

## Design decisions

- **Postgres is the source of truth.** Redis only holds a small number of in-flight jobs. If Redis is lost, nothing is lost: the rows are still in Postgres.
- **Idempotency comes from constraints, not code.**
  - `UNIQUE (user_id, job_id)` means a user can never apply to the same job twice, even with concurrent requests. I tested 4 parallel apply-runs: 338 applications, 0 duplicates.
  - `UNIQUE (canonical_url)` makes ingestion safe to re-run.
- **Layers.** routes → controllers → services → repositories. SQL only lives in repositories and is always parameterized. Errors use `AppError` and one central handler.
- **No N+1.**
  - Matches is always 3 queries (user, count, page), whatever the page size.
  - An apply-run is one `INSERT ... SELECT` with a JOIN that creates all applications at once.
- **Indexes.** I checked each one with `EXPLAIN` on this dataset.

| Index | Used by |
|---|---|
| `idx_jobs_match (normalized_title, city)` | Matches count query (bitmap index scan) and the apply-run `INSERT ... SELECT` |
| `idx_jobs_order (posted_at DESC, id)` | Matches page query: walks in order and stops after `LIMIT` |
| `idx_app_pending (user_id, id) WHERE status = 'pending'` | Dispatcher picks a user's oldest pending application (index-only scan) |
| `UNIQUE (user_id, job_id)` | `NOT EXISTS` check and `ON CONFLICT` in apply-runs |
| `UNIQUE (canonical_url)` | `ON CONFLICT` in ingestion |

## Fair queueing

The API writes `pending` rows. A dispatcher loop in the worker process moves them to BullMQ:

- **Round robin.** In one transaction, the dispatcher picks the user with pending work who waited longest (`ORDER BY users.last_served_at NULLS FIRST`). It takes that user's oldest pending application, marks it `queued` and updates the user's `last_served_at`.
- **Small queue.** At most `MAX_IN_FLIGHT` (default 5) jobs are waiting, active or delayed in BullMQ. A new user therefore waits for at most a few jobs, never for someone else's whole backlog.
- **`FOR UPDATE SKIP LOCKED`.** Two dispatchers can never claim the same row.
- **`queue.add` after COMMIT, with `jobId: app-<id>`.** Adding the same application twice does nothing.
- **Retries.** `APPLY_ATTEMPTS` (default 3) with exponential backoff. The last failure sets the status to `failed`, with `attempts` and `last_error` saved.
- **Startup recovery.** A crash between COMMIT and `queue.add` would leave rows in `queued` with no job. On startup the worker resets `queued` rows to `pending` so they are dispatched again. The `jobId` makes this safe for rows that still have a job in Redis.
- **Graceful shutdown.** The worker stops the dispatcher and lets active jobs finish before it exits.

**Evidence.** A heavy user (686 applications) and a light user (5) started apply-runs right after each other. The dispatch order was `heavy, light, heavy, light, heavy, light, heavy, light, heavy, light, heavy, heavy, ...`. The light user finished in about 4 seconds, while the heavy user still had 657 pending.

## Tests

```bash
npm install
npm test
```

`npm test` runs `tests/loopcv.postman_collection.json` with newman against the running API: 10 requests and 17 assertions. They cover validation, normalization, pagination, 404s and apply-run idempotency. The collection can be run many times in a row, and it can also be imported into Postman or Thunder Client.

## Trade-offs and next steps

- **Pagination.** OFFSET pagination is simple but slows down on deep pages. A cursor on `(posted_at, id)` would fix that, and the index already supports it.
- **Recovery.** Startup recovery assumes one worker process. An outbox table, or a periodic check of `queued` rows against BullMQ, would work with many workers.
- **Repeated requests.** An `Idempotency-Key` header on `POST /apply-runs` would let a retried request return the same run, instead of creating a new empty one.
- **Radius search.** Jobs from the dict locations have lat/lon. A radius filter could use haversine in SQL, or PostGIS.
- **Unit tests.** `normalize.py` and `normalize.js` need unit tests. Today they are only checked against each other and through the API tests.
- **Monitoring.** Metrics and a queue dashboard (e.g. Bull Board).
- **Weighted fairness.** Paid users could get more slots per round.

## AI usage

I discussed the design, schema and step plan with an AI assistant. The code was generated step by step with Claude Code. I reviewed, ran and tested every step before moving on. All prompts are in [AI_LOG.md](AI_LOG.md).
