# 長期家計分析・資産推移Webアプリ（kakeibo-app）

## 目的・ゴール
- 毎月・毎年の家計と資産（銀行3口座＋NISA）を一目で把握すること
- 節約に向けて今月を振り返り、来月の目標を決めて資産を増やし続けること

## 家計管理ルール（引落日基準）
- 利用日ではなく「口座からお金が動いた日（25日給料・27日引落）」をその月の確定収支とする（月初出金の家計10万円は当月支出に含める）
- 想定手取り基準：`170,000円`（基本生活費・固定費計 `129,865円` ＋ カード通常枠 `42,000円` ＝ `171,865円`）
- 口座構成：
  1. 三井住友銀行（給与受取・固定費・住民税用予備費）
  2. りそな銀行（立替交通費＋毎月+10,000円積立）
  3. 楽天銀行（翌月27日カード引落用プール）
  4. NISA（投資元本・時価評価額）

## ファイル構成・技術仕様
- フロントエンド：`index.html` / `style.css` / `app.js` / `config.js`（GitHub Pages 公開）
- バックエンド（DB / 認証 / AI中継）：Supabase（`monthly_records`, `daily_records`, `ai_reports`, `ai_usage_logs`, `special_events`）
- Edge Function：`supabase/functions/analyze-kakeibo/index.ts`（Gemini API 呼び出し・自動フォールバック・直接DB保存）
- 自動デプロイ・自動テスト：
  - `.github/workflows/e2e-test.yml`：`main` ブランチへのプッシュ時（GitHub Pages 公開時）および PR 時に単体テスト（`npm test`）と Playwright E2Eテスト（`npm run test:e2e`）を自動実行
  - `.github/workflows/deploy-functions.yml`：テスト合格後に Supabase Edge Function を自動デプロイ
- 変更時のテスト見直しルール：コード変更ごとの E2E テスト要否チェックを `AGENTS.md` に定義済み
- セキュリティ：`.env` は `.gitignore` で除外済み、`GEMINI_API_KEY` は Supabase Secrets に保管
