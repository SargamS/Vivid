ALTER TABLE platform_accounts ADD COLUMN IF NOT EXISTS profile_data jsonb;
ALTER TABLE platform_accounts ADD COLUMN IF NOT EXISTS profile_sync_at timestamptz;
ALTER TABLE platform_accounts ADD COLUMN IF NOT EXISTS profile_sync_error text;
