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
