"""Load data/jobs.json, validate, normalize, dedup and insert into Postgres."""
import json
import os
from collections import Counter

import psycopg

from normalize import canonical_url, normalize_title, parse_date, parse_location

# Paths are relative to the working dir: project root locally, /app in the container.
JOBS_PATH = "data/jobs.json"
REJECTED_PATH = "data/rejected.jsonl"
DATABASE_URL = os.environ["DATABASE_URL"]
DEDUP_WINDOW_DAYS = int(os.environ.get("DEDUP_WINDOW_DAYS", "3"))

INSERT_SQL = """
INSERT INTO jobs (id, title_raw, normalized_title, seniority, company, city, country,
                  is_remote, posted_at, url, canonical_url, duplicates_count)
VALUES (%(id)s, %(title_raw)s, %(normalized_title)s, %(seniority)s, %(company)s, %(city)s, %(country)s,
        %(is_remote)s, %(posted_at)s, %(url)s, %(canonical_url)s, %(duplicates_count)s)
ON CONFLICT (canonical_url) DO NOTHING
"""


def is_text(value):
    return isinstance(value, str) and value.strip() != ""


def validate(rec):
    """Return (reason, None) for a bad record, or (None, normalized row) for a good one."""
    if not is_text(rec.get("title")):
        return "missing_title", None
    if not is_text(rec.get("company")):
        return "missing_company", None
    location = parse_location(rec.get("location"))
    if location is None:
        return "invalid_location", None
    posted_at = parse_date(rec.get("posted_at"))
    if posted_at is None:
        return "invalid_date", None
    if not is_text(rec.get("url")):
        return "missing_url", None

    city, country, location_remote = location
    title, seniority, remote_hint = normalize_title(rec["title"])
    return None, {
        "id": rec["id"],
        "title_raw": rec["title"].strip(),
        "normalized_title": title,
        "seniority": seniority,
        "company": rec["company"].strip(),
        "city": city,
        "country": country,
        "is_remote": location_remote or remote_hint,
        "posted_at": posted_at,
        "url": rec["url"].strip(),
        "canonical_url": canonical_url(rec["url"]),
        "duplicates_count": 0,
    }


def dedup(rows):
    """Keep the earliest posting; later copies only bump its duplicates_count."""
    # Sorting first means the first record seen is the one to keep, so one dict pass is enough:
    # O(n log n) overall instead of comparing every pair.
    rows.sort(key=lambda r: (r["posted_at"], r["id"]))
    by_url = {}
    by_key = {}
    kept = []
    merged = 0

    for row in rows:
        original = by_url.get(row["canonical_url"])
        if original is None:
            key = "|".join([row["company"].lower(), row["normalized_title"], row["seniority"], (row["city"] or "").lower()])
            candidate = by_key.get(key)
            # The window is measured from the kept record, so a long chain of reposts does not merge forever.
            if candidate and (row["posted_at"] - candidate["posted_at"]).days <= DEDUP_WINDOW_DAYS:
                original = candidate

        if original is not None:
            original["duplicates_count"] += 1
            # Later copies of this url must merge into the same kept record.
            by_url[row["canonical_url"]] = original
            merged += 1
            continue

        kept.append(row)
        by_url[row["canonical_url"]] = row
        by_key[key] = row

    return kept, merged


def main():
    with open(JOBS_PATH, encoding="utf-8") as f:
        records = json.load(f)

    rejects = Counter()
    valid = []
    with open(REJECTED_PATH, "w", encoding="utf-8") as out:
        for rec in records:
            reason, row = validate(rec)
            if reason:
                rejects[reason] += 1
                out.write(json.dumps({**rec, "reason": reason}, ensure_ascii=False) + "\n")
            else:
                valid.append(row)

    kept, merged = dedup(valid)

    # One transaction: the connection block commits at the end, or rolls back on error.
    with psycopg.connect(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.executemany(INSERT_SQL, kept)
            inserted = cur.rowcount

    print(f"total records:      {len(records)}")
    print(f"rejected:           {sum(rejects.values())}")
    for reason, count in sorted(rejects.items()):
        print(f"  {reason:<17} {count}")
    print(f"duplicates merged:  {merged}")
    print(f"unique jobs:        {len(kept)}")
    print(f"inserted:           {inserted}")


if __name__ == "__main__":
    main()
