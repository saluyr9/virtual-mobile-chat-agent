CREATE UNIQUE INDEX IF NOT EXISTS uq_phones_device ON phones(provider_device_id) WHERE provider_device_id IS NOT NULL AND deleted_at IS NULL;
