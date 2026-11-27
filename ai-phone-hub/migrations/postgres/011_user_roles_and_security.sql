ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'operator';
UPDATE users SET role = 'owner' WHERE id = (SELECT id FROM users ORDER BY created ASC LIMIT 1);

CREATE TABLE IF NOT EXISTS host_pairings (
  id TEXT PRIMARY KEY,
  token TEXT UNIQUE,
  name TEXT,
  host_ip TEXT,
  status TEXT DEFAULT 'pending',
  created BIGINT,
  expires_at BIGINT,
  paired_at BIGINT
);

CREATE TABLE IF NOT EXISTS system_backups (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  filename TEXT,
  size_bytes BIGINT,
  checksum_sha256 TEXT,
  kind TEXT,
  created BIGINT,
  status TEXT
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_host_pairings_token ON host_pairings(token);
CREATE INDEX IF NOT EXISTS idx_system_backups_user ON system_backups(user_id);
