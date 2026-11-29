-- ============================================================================
-- 長期家計分析・資産推移Webアプリ用 Supabase テーブル＆セキュリティ設定SQL
-- ----------------------------------------------------------------------------
-- Supabase の管理画面左メニュー「SQL Editor」を開き、
-- このファイルの中身をすべて貼り付けて「Run」を押してください。
-- ============================================================================

-- 1. 月次確定データ用テーブル（monthly_records）
CREATE TABLE IF NOT EXISTS public.monthly_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  month text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'), -- 例: '2026-11'
  salary integer NOT NULL DEFAULT 0,
  transport integer NOT NULL DEFAULT 0,
  other_income integer NOT NULL DEFAULT 0,
  household integer NOT NULL DEFAULT 0,
  scholarship integer NOT NULL DEFAULT 0,
  rakuten_card integer NOT NULL DEFAULT 0,
  paypay_card integer NOT NULL DEFAULT 0,
  spot_expense integer NOT NULL DEFAULT 0,
  smbc_balance integer NOT NULL DEFAULT 0,
  resona_balance integer NOT NULL DEFAULT 0,
  rakuten_balance integer NOT NULL DEFAULT 0,
  memo text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, month) -- 同じユーザー・同じ年月は1件として上書き管理
);

-- 2. 毎日の記録用テーブル（daily_records：現金利用と無駄遣いの有無）
CREATE TABLE IF NOT EXISTS public.daily_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  date date NOT NULL, -- 例: '2026-11-29'
  cash_amount integer NOT NULL DEFAULT 0,
  is_wasteful boolean NOT NULL DEFAULT false,
  memo text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 日付検索を速くするためのインデックス
CREATE INDEX IF NOT EXISTS idx_daily_records_user_date
  ON public.daily_records (user_id, date DESC);

-- 3. 行レベルセキュリティ（RLS）の有効化
-- ※ これをオンにすることで、ログインした本人以外のデータアクセスを完全に遮断します
ALTER TABLE public.monthly_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_records ENABLE ROW LEVEL SECURITY;

-- 4. 本人のみ読み書きを許可するポリシーを作成
DROP POLICY IF EXISTS "Users can manage own monthly_records" ON public.monthly_records;
CREATE POLICY "Users can manage own monthly_records"
  ON public.monthly_records
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage own daily_records" ON public.daily_records;
CREATE POLICY "Users can manage own daily_records"
  ON public.daily_records
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 5. ログイン済みユーザー（authenticated）にテーブル操作権限を付与
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON TABLE public.monthly_records TO authenticated;
GRANT ALL ON TABLE public.daily_records TO authenticated;
