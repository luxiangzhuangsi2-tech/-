-- ============================================================================
-- PostgREST スキーマキャッシュ強制更新（NISA列の即時認識用）
-- ----------------------------------------------------------------------------
-- 念のため NISA 列の存在確認も行い、APIサーバーのキャッシュを再読み込みさせます。
-- ============================================================================

ALTER TABLE public.monthly_records
  ADD COLUMN IF NOT EXISTS nisa_principal integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS nisa_balance integer NOT NULL DEFAULT 0;

NOTIFY pgrst, 'reload schema';
