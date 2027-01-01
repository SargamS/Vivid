CREATE TABLE IF NOT EXISTS contest_participation (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contest_id uuid NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  platform text NOT NULL REFERENCES platforms(slug),
  external_id text NOT NULL,
  first_activity_at timestamptz NOT NULL,
  last_activity_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, contest_id)
);
CREATE INDEX IF NOT EXISTS contest_participation_user_idx ON contest_participation(user_id, platform);

ALTER TABLE platform_accounts ADD COLUMN IF NOT EXISTS last_sync_error text;

ALTER TABLE contest_participation ENABLE ROW LEVEL SECURITY;
