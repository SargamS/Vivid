-- The API connects as the table owner and enforces ownership in code.
-- Enabling RLS with no policies denies Supabase's public "anon" and "authenticated"
-- roles (PostgREST) any access to these tables. New tables need the same line.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
