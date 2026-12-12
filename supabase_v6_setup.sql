-- ============================================================================
-- v6 追加設定SQL: 個別株（確信枠）評価額・奨学金残高（負債）カラム追加
-- ----------------------------------------------------------------------------
-- Supabase の「SQL Editor」->「New query」に貼り付けて「Run」を押してください。
-- ============================================================================

ALTER TABLE public.monthly_records
  ADD COLUMN IF NOT EXISTS stock_balance integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS scholarship_debt integer NOT NULL DEFAULT 0;

NOTIFY pgrst, 'reload schema';
