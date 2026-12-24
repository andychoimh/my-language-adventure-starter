-- Allow parent reset audit rows in reading_events.
-- The original CHECK on event_type only allowed chapter_started, chapter_completed and manual_sync,
-- so POST /api/reset failed with a constraint error. Existing rows are copied unchanged.
CREATE TABLE reading_events_new (id TEXT PRIMARY KEY, reader TEXT NOT NULL CHECK (reader IN ('lammy','piggy','test')), chapter_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK (event_type IN ('chapter_started','chapter_completed','manual_sync','chapter_reset','reset_denied')), choice_id TEXT, reason_text TEXT, stumble_words TEXT, recall_passed INTEGER, tomorrow_pick TEXT, diligence_note TEXT, device_id TEXT, occurred_at TEXT NOT NULL, received_at TEXT NOT NULL);
INSERT INTO reading_events_new SELECT * FROM reading_events;
DROP TABLE reading_events;
ALTER TABLE reading_events_new RENAME TO reading_events;
CREATE INDEX idx_events_reader_time ON reading_events (reader, received_at);
CREATE INDEX idx_events_received ON reading_events (received_at);
