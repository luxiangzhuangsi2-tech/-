-- v5: ai_reports に今月の目標（週次見直し用）列を追加
ALTER TABLE public.ai_reports
  ADD COLUMN IF NOT EXISTS current_month_goal text NOT NULL DEFAULT '';

NOTIFY pgrst, 'reload schema';
