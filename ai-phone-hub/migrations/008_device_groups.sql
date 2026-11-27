CREATE TABLE IF NOT EXISTS device_groups(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,created BIGINT NOT NULL,updated BIGINT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_device_groups_user_name ON device_groups(user_id,name);
CREATE TABLE IF NOT EXISTS device_group_phones(group_id TEXT NOT NULL REFERENCES device_groups(id) ON DELETE CASCADE,phone_id TEXT NOT NULL REFERENCES phones(id) ON DELETE CASCADE,added BIGINT NOT NULL,PRIMARY KEY(group_id,phone_id));
CREATE INDEX IF NOT EXISTS idx_device_group_phones_phone ON device_group_phones(phone_id);
