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
