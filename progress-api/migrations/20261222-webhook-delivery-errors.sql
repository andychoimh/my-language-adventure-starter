-- Additive migration: record why a completion webhook delivery failed.
-- Optional: the worker adds this column itself if it is missing, and falls back to the
-- original columns if it cannot, so delivery tracking keeps working either way.
ALTER TABLE webhook_deliveries ADD COLUMN last_error TEXT;
