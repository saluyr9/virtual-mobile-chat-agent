CREATE TABLE IF NOT EXISTS phone_recovery_state(
 phone_id TEXT PRIMARY KEY REFERENCES phones(id) ON DELETE CASCADE,
 last_attempt_at BIGINT NOT NULL,
 window_started_at BIGINT NOT NULL,
 attempts_in_window INT NOT NULL DEFAULT 1,
 last_result TEXT NOT NULL DEFAULT 'attempted'
);
CREATE INDEX IF NOT EXISTS idx_phone_recovery_attempt ON phone_recovery_state(last_attempt_at);
