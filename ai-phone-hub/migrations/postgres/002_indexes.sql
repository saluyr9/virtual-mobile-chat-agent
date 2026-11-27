-- GENERATED from ../002_indexes.sql (INT->BIGINT: ms timestamps overflow 32-bit; INTEGER PRIMARY KEY->BIGSERIAL). UNTESTED on a real PostgreSQL server.
CREATE INDEX IF NOT EXISTS idx_phones_user ON phones(user_id,deleted_at,created);
CREATE INDEX IF NOT EXISTS idx_targets_task ON targets(task_id,status);
CREATE INDEX IF NOT EXISTS idx_targets_phone ON targets(phone_id,status);
CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id,created);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conv_id,created);
CREATE INDEX IF NOT EXISTS idx_logs_scope ON logs(user_id,phone_id,task_id);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(exp);
