-- ============================================================================
-- v5 追加設定SQL: 今月の節約目標（週次見直し用）カラム追加
-- ----------------------------------------------------------------------------
-- Supabase の「SQL Editor」->「New query」に貼り付けて「Run」を押してください。
-- ============================================================================

ALTER TABLE public.ai_reports
  ADD COLUMN IF NOT EXISTS current_month_goal text NOT NULL DEFAULT '';

NOTIFY pgrst, 'reload schema';
