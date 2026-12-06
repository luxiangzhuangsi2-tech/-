-- ============================================================================
-- AI分析・カード明細・API利用ログ用 追加テーブル設定SQL
-- ----------------------------------------------------------------------------
-- Supabase の「SQL Editor」->「New query」に貼り付けて「Run」を押してください。
-- ============================================================================

-- 1. 月次AI分析＆カード明細レポート用テーブル（ai_reports）
CREATE TABLE IF NOT EXISTS public.ai_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  month text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'), -- 例: '2026-11'
  rakuten_total integer NOT NULL DEFAULT 0,
  paypay_total integer NOT NULL DEFAULT 0,
  card_items jsonb NOT NULL DEFAULT '[]'::jsonb, -- 読み取った明細配列
  analysis_summary text NOT NULL DEFAULT '',     -- 今月の振り返り・週次状況
  current_month_goal text NOT NULL DEFAULT '',   -- 今月の節約目標（週次見直し用）
  next_month_goal text NOT NULL DEFAULT '',      -- 来月の目標
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, month)
);

-- 2. Gemini API クレジット・トークン利用ログ用テーブル（ai_usage_logs）
CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  month text NOT NULL,
  model text NOT NULL,
  prompt_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  total_tokens integer NOT NULL DEFAULT 0,
  estimated_usd numeric(10, 6) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_user_created
  ON public.ai_usage_logs (user_id, created_at DESC);

-- 3. RLS（行レベルセキュリティ）と権限付与
ALTER TABLE public.ai_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own ai_reports" ON public.ai_reports;
CREATE POLICY "Users can manage own ai_reports"
  ON public.ai_reports
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage own ai_usage_logs" ON public.ai_usage_logs;
CREATE POLICY "Users can manage own ai_usage_logs"
  ON public.ai_usage_logs
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT ALL ON TABLE public.ai_reports TO authenticated;
GRANT ALL ON TABLE public.ai_usage_logs TO authenticated;
