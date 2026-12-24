-- Additive migration: private story links for multi-parent families (/s/<token>).
-- Maps an opaque random token to one reader. Strictly CREATE TABLE IF NOT EXISTS, so it is
-- safe to run more than once and never touches existing progress.
-- The worker also creates this table on first use, so applying this file is optional.
CREATE TABLE IF NOT EXISTS reader_tokens (
  token TEXT PRIMARY KEY,
  reader_id TEXT NOT NULL,
  family_id TEXT NOT NULL DEFAULT 'default',
  display_name TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_reader_tokens_reader ON reader_tokens (reader_id);
