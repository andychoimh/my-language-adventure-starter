-- Additive migration: parent settings stored on the server, including the Parent PIN override.
-- When a parent changes the PIN in Parent Settings, the worker stores a salted SHA-256 hash
-- under the key parent_pin_hash (format sha256:<salt hex>:<hash hex>). With no row, the
-- PARENT_PIN secret on the Pages project stays the live PIN.
-- Strictly CREATE TABLE IF NOT EXISTS, so it is safe to run more than once.
-- The worker also creates this table on first use, so applying this file is optional.
CREATE TABLE IF NOT EXISTS parent_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
