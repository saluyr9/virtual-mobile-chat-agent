-- GENERATED from ../003_login_attempts.sql (INT->BIGINT). UNTESTED on a real PostgreSQL server.
CREATE TABLE IF NOT EXISTS login_attempts(email TEXT PRIMARY KEY,fails BIGINT,locked_until BIGINT);
