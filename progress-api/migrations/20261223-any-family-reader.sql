-- Let any family reader id save progress, not only the demo readers.
-- The earlier CHECK on reader only allowed 'lammy', 'piggy' and 'test', so a family reader
-- such as a renamed single reader could not be stored. Existing rows are copied unchanged.
-- The worker also creates this table automatically when a fresh database has none.
CREATE TABLE IF NOT EXISTS reading_events (id TEXT PRIMARY KEY, reader TEXT NOT NULL, chapter_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK (event_type IN ('chapter_started','chapter_completed','manual_sync','chapter_reset','reset_denied')), choice_id TEXT, reason_text TEXT, stumble_words TEXT, recall_passed INTEGER, tomorrow_pick TEXT, diligence_note TEXT, device_id TEXT, occurred_at TEXT NOT NULL, received_at TEXT NOT NULL);
CREATE TABLE reading_events_new (id TEXT PRIMARY KEY, reader TEXT NOT NULL, chapter_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK (event_type IN ('chapter_started','chapter_completed','manual_sync','chapter_reset','reset_denied')), choice_id TEXT, reason_text TEXT, stumble_words TEXT, recall_passed INTEGER, tomorrow_pick TEXT, diligence_note TEXT, device_id TEXT, occurred_at TEXT NOT NULL, received_at TEXT NOT NULL);
INSERT INTO reading_events_new SELECT * FROM reading_events;
DROP TABLE reading_events;
ALTER TABLE reading_events_new RENAME TO reading_events;
CREATE INDEX IF NOT EXISTS idx_events_reader_time ON reading_events (reader, received_at);
CREATE INDEX IF NOT EXISTS idx_events_received ON reading_events (received_at);
