CREATE TABLE IF NOT EXISTS phone_health_checks(
 phone_id TEXT PRIMARY KEY REFERENCES phones(id) ON DELETE CASCADE,
 checked_at BIGINT NOT NULL,
 last_success_at BIGINT,
 reachable BOOLEAN NOT NULL DEFAULT FALSE,
 provider_state TEXT,
 detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_phone_health_checked ON phone_health_checks(checked_at);
