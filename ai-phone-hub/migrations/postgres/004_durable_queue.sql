-- GENERATED from ../004_durable_queue.sql (INT->BIGINT). UNTESTED on a real PostgreSQL server.
ALTER TABLE targets ADD COLUMN queued_at BIGINT;
ALTER TABLE targets ADD COLUMN not_before BIGINT;
ALTER TABLE targets ADD COLUMN lease_owner TEXT;
ALTER TABLE targets ADD COLUMN lease_until BIGINT;
ALTER TABLE targets ADD COLUMN lease_token TEXT;
ALTER TABLE targets ADD COLUMN cancel_requested BIGINT DEFAULT 0;
ALTER TABLE tasks ADD COLUMN paused BIGINT DEFAULT 0;
ALTER TABLE tasks ADD COLUMN concurrency BIGINT;
ALTER TABLE phones ADD COLUMN cooldown_until BIGINT DEFAULT 0;
ALTER TABLE phones ADD COLUMN last_active BIGINT DEFAULT 0;
CREATE TABLE IF NOT EXISTS user_flags(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,paused BIGINT DEFAULT 0,stopped BIGINT DEFAULT 0);
CREATE UNIQUE INDEX IF NOT EXISTS uq_targets_running_phone ON targets(phone_id) WHERE status='running';
CREATE INDEX IF NOT EXISTS idx_targets_claim ON targets(status,queued_at);
CREATE INDEX IF NOT EXISTS idx_targets_lease ON targets(status,lease_until);
