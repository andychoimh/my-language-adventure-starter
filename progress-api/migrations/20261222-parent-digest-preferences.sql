-- Additive migration: parent digest preference storage for self-serve 1-click cadence updates.
-- Non-destructive: creates parent_digest_preferences and seeds the default family row.

CREATE TABLE IF NOT EXISTS parent_digest_preferences (
  family_id TEXT PRIMARY KEY DEFAULT 'default',
  cadence TEXT NOT NULL CHECK (cadence IN ('twice_weekly', 'weekly', 'paused')) DEFAULT 'twice_weekly',
  days_json TEXT NOT NULL DEFAULT '["wed","sun"]',
  local_time TEXT NOT NULL DEFAULT '21:00',
  timezone TEXT NOT NULL DEFAULT 'Asia/Singapore',
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO parent_digest_preferences (
  family_id,
  cadence,
  days_json,
  local_time,
  timezone,
  updated_at
) VALUES (
  'default',
  'twice_weekly',
  '["wed","sun"]',
  '21:00',
  'Asia/Singapore',
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
);
