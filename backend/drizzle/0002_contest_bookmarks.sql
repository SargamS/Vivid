CREATE TABLE IF NOT EXISTS "contest_bookmarks" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "contest_id" uuid NOT NULL REFERENCES "contests"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "contest_bookmarks_user_id_contest_id_pk" PRIMARY KEY("user_id", "contest_id")
);
CREATE INDEX IF NOT EXISTS "contest_bookmarks_user_idx" ON "contest_bookmarks" ("user_id", "created_at");
ALTER TABLE "contest_bookmarks" ENABLE ROW LEVEL SECURITY;
