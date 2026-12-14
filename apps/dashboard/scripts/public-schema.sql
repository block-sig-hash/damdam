-- Apply each block to its own private D1 database.
-- damdam-site-stats
CREATE TABLE IF NOT EXISTS site_counts (
  day TEXT NOT NULL DEFAULT (date('now')),
  locale TEXT NOT NULL CHECK(locale IN ('en','fr')),
  event TEXT NOT NULL CHECK(event IN ('view','access','pilot','contact')),
  total INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(day,locale,event)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS campaign_counts (
  day TEXT NOT NULL DEFAULT (date('now')),
  locale TEXT NOT NULL CHECK(locale IN ('en','fr')),
  source TEXT NOT NULL,
  medium TEXT NOT NULL,
  campaign TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(day,locale,source,medium,campaign)
) WITHOUT ROWID;

-- damdam-waitlist
CREATE TABLE IF NOT EXISTS early_access (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  kind TEXT NOT NULL CHECK(kind IN ('personal','team')),
  locale TEXT NOT NULL CHECK(locale IN ('en','fr')),
  requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  notice TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS by_time ON early_access(requested_at);
