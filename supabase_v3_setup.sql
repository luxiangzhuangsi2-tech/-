-- ============================================================================
-- 機能拡張 v3（スポット払い内容メモ・固定費マスタ）用 追加SQL
-- ----------------------------------------------------------------------------
-- Supabase の「SQL Editor」->「New query」に貼り付けて「Run」を押してください。
-- ============================================================================

-- 1. monthly_records テーブルにスポット払い内容メモ（spot_memo）カラムを追加
ALTER TABLE public.monthly_records
  ADD COLUMN IF NOT EXISTS spot_memo text NOT NULL DEFAULT '';

-- 2. 固定費・予算マスタ用テーブル（fixed_cost_masters）
CREATE TABLE IF NOT EXISTS public.fixed_cost_masters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  category_group text NOT NULL DEFAULT '基本生活費・固定費', -- '基本生活費・固定費' | 'カード通常枠' | '別枠（スポット年払い）'
  name text NOT NULL,
  budget_amount integer NOT NULL DEFAULT 0,
  cycle text NOT NULL DEFAULT '毎月', -- '毎月' | '年1回'
  payment_method text NOT NULL DEFAULT '',
  memo text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fixed_cost_masters_user_sort
  ON public.fixed_cost_masters (user_id, sort_order ASC);

-- 3. RLS（行レベルセキュリティ）と権限付与
ALTER TABLE public.fixed_cost_masters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own fixed_cost_masters" ON public.fixed_cost_masters;
CREATE POLICY "Users can manage own fixed_cost_masters"
  ON public.fixed_cost_masters
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT ALL ON TABLE public.fixed_cost_masters TO authenticated;
