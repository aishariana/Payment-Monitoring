-- ============================================================================
-- Payment Monitoring — Initial PostgreSQL Schema & Row Level Security (Supabase)
-- Target: Supabase PostgreSQL 15+
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. master_tables
CREATE TABLE IF NOT EXISTS public.master_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  primary_col_label TEXT NOT NULL DEFAULT 'Nama Item',
  sort_order INT NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. table_columns (seluruh kolom is_core = false / bebas diubah tipenya & dihapus)
CREATE TABLE IF NOT EXISTS public.table_columns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_table_id UUID NOT NULL REFERENCES public.master_tables(id) ON DELETE CASCADE,
  col_key TEXT NOT NULL,
  label TEXT NOT NULL,
  col_type TEXT NOT NULL CHECK (col_type IN (
    'text','textarea','category','status','number','currency',
    'date','deadline_date','reminder_date','cycle','boolean','url'
  )),
  sort_order INT NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT true,
  show_in_gantt BOOLEAN NOT NULL DEFAULT false,
  is_core BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(master_table_id, col_key)
);

-- 3. records
CREATE TABLE IF NOT EXISTS public.records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_table_id UUID NOT NULL REFERENCES public.master_tables(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  row_highlight TEXT NOT NULL DEFAULT '' CHECK (row_highlight IN ('','orange','blue')),
  is_closed BOOLEAN NOT NULL DEFAULT false,
  closed_date DATE NULL,
  closed_note TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. record_values
CREATE TABLE IF NOT EXISTS public.record_values (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id UUID NOT NULL REFERENCES public.records(id) ON DELETE CASCADE,
  column_id UUID NOT NULL REFERENCES public.table_columns(id) ON DELETE CASCADE,
  value_text TEXT NULL,
  is_closed BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(record_id, column_id)
);

-- 5. profiles (terhubung 1:1 dengan auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('super_admin','editor','viewer')),
  access_scope TEXT NOT NULL DEFAULT 'all' CHECK (access_scope IN ('all','tables','custom')),
  active BOOLEAN NOT NULL DEFAULT true,
  session_version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login TIMESTAMPTZ NULL
);

-- 6. user_access
CREATE TABLE IF NOT EXISTS public.user_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  master_table_id UUID NOT NULL REFERENCES public.master_tables(id) ON DELETE CASCADE,
  record_id UUID NULL REFERENCES public.records(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_access_table_null
  ON public.user_access(user_id, master_table_id)
  WHERE record_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_access_table_record
  ON public.user_access(user_id, master_table_id, record_id)
  WHERE record_id IS NOT NULL;

-- 7. audit_logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id BIGSERIAL PRIMARY KEY,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  username TEXT NOT NULL,
  role TEXT NOT NULL,
  master_table_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON public.audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_master_table ON public.audit_logs(master_table_name);

-- 8. login_attempts (proteksi brute-force di serverless Vercel)
CREATE TABLE IF NOT EXISTS public.login_attempts (
  username TEXT PRIMARY KEY,
  fail_count INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- RLS Helper Functions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.active = true
      AND p.role = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_editor_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.active = true
      AND p.role IN ('super_admin', 'editor')
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_table(target_table_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.active = true
      AND (
        p.role = 'super_admin'
        OR p.access_scope = 'all'
        OR (
          p.access_scope = 'tables'
          AND EXISTS (
            SELECT 1 FROM public.user_access ua
            WHERE ua.user_id = p.id
              AND ua.master_table_id = target_table_id
              AND ua.record_id IS NULL
          )
        )
        OR (
          p.access_scope = 'custom'
          AND EXISTS (
            SELECT 1 FROM public.user_access ua
            WHERE ua.user_id = p.id
              AND ua.master_table_id = target_table_id
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_record(target_record_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.records r
    JOIN public.profiles p ON p.id = auth.uid()
    WHERE r.id = target_record_id
      AND p.active = true
      AND (
        p.role = 'super_admin'
        OR p.access_scope = 'all'
        OR (
          p.access_scope = 'tables'
          AND EXISTS (
            SELECT 1 FROM public.user_access ua
            WHERE ua.user_id = p.id
              AND ua.master_table_id = r.master_table_id
              AND ua.record_id IS NULL
          )
        )
        OR (
          p.access_scope = 'custom'
          AND EXISTS (
            SELECT 1 FROM public.user_access ua
            WHERE ua.user_id = p.id
              AND ua.master_table_id = r.master_table_id
              AND (ua.record_id IS NULL OR ua.record_id = r.id)
          )
        )
      )
  );
$$;

-- ============================================================================
-- Enable Row Level Security (RLS) on All Domain Tables
-- ============================================================================

ALTER TABLE public.master_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.table_columns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.record_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;

-- master_tables policies
CREATE POLICY "master_tables_select" ON public.master_tables
  FOR SELECT USING (public.can_access_table(id));
CREATE POLICY "master_tables_admin_write" ON public.master_tables
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- table_columns policies
CREATE POLICY "table_columns_select" ON public.table_columns
  FOR SELECT USING (public.can_access_table(master_table_id));
CREATE POLICY "table_columns_admin_write" ON public.table_columns
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- records policies
CREATE POLICY "records_select" ON public.records
  FOR SELECT USING (public.can_access_record(id));
CREATE POLICY "records_insert" ON public.records
  FOR INSERT WITH CHECK (public.is_editor_or_admin() AND public.can_access_table(master_table_id));
CREATE POLICY "records_update" ON public.records
  FOR UPDATE USING (public.is_editor_or_admin() AND public.can_access_record(id))
  WITH CHECK (public.is_editor_or_admin() AND public.can_access_table(master_table_id));
CREATE POLICY "records_delete" ON public.records
  FOR DELETE USING (public.is_super_admin());

-- record_values policies
CREATE POLICY "record_values_select" ON public.record_values
  FOR SELECT USING (public.can_access_record(record_id));
CREATE POLICY "record_values_write" ON public.record_values
  FOR ALL USING (public.is_editor_or_admin() AND public.can_access_record(record_id))
  WITH CHECK (public.is_editor_or_admin() AND public.can_access_record(record_id));

-- profiles policies
CREATE POLICY "profiles_self_or_admin_select" ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_super_admin());
CREATE POLICY "profiles_admin_write" ON public.profiles
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- user_access policies
CREATE POLICY "user_access_self_or_admin_select" ON public.user_access
  FOR SELECT USING (user_id = auth.uid() OR public.is_super_admin());
CREATE POLICY "user_access_admin_write" ON public.user_access
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- audit_logs policies
CREATE POLICY "audit_logs_admin_select" ON public.audit_logs
  FOR SELECT USING (public.is_super_admin());
CREATE POLICY "audit_logs_admin_delete" ON public.audit_logs
  FOR DELETE USING (public.is_super_admin());

-- ============================================================================
-- Schema, Table, Sequence & Function Privileges
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
