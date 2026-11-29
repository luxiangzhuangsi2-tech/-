-- ============================================================================
-- 機能拡張（NISA管理・年払い予定リスト）用 追加SQL
-- ----------------------------------------------------------------------------
-- Supabase の「SQL Editor」->「New query」に貼り付けて「Run」を押してください。
-- ============================================================================

-- 1. monthly_records テーブルに NISA 投資元本・時価評価額カラムを追加
ALTER TABLE public.monthly_records
  ADD COLUMN IF NOT EXISTS nisa_principal integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS nisa_balance integer NOT NULL DEFAULT 0;

-- 2. 年払い・特別支出予定リスト用テーブル（special_events）
CREATE TABLE IF NOT EXISTS public.special_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  target_month text NOT NULL CHECK (target_month ~ '^\d{4}-\d{2}$'), -- 例: '2027-06'
  title text NOT NULL,
  estimated_amount integer NOT NULL DEFAULT 0,
  memo text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_special_events_user_month
  ON public.special_events (user_id, target_month ASC);

-- 3. RLS（行レベルセキュリティ）と権限付与
ALTER TABLE public.special_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own special_events" ON public.special_events;
CREATE POLICY "Users can manage own special_events"
  ON public.special_events
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT ALL ON TABLE public.special_events TO authenticated;
