# プロジェクト開発ルール（kakeibo-app）

## 変更ごとのE2Eテスト・単体テスト見直しルール（必須）

このプロジェクトの画面・処理・設定（`index.html`、`app.js`、`kakeibo-logic.js`、`style.css`、`config.js` など）を変更する際は、変更完了前に以下を必ず実施すること。

1. **テスト影響の調査と更新**：HTML の `id` / `name` / `data-tab` / 文言、画面導線、計算・保存ロジックの変更や新機能追加があった場合は、同じ変更の中で `tests/e2e/kakeibo.spec.js`（必要に応じて `tests/regression.test.js`）を更新・追加する。
2. **テストの実行**：変更完了前に必ず `npm run test:e2e`（および Node.js 20+ 環境では `npm test`）を実行し、全件合格を確認する。
   - ※ ローカルの Node.js が v16 の場合は `npm test`（`node --test`）が非対応のため、単体テストは GitHub Actions（Node.js 20）でも実行される点に留意する。

---

## 詳細仕様・監査手順（スキル参照）

機能追加・AIプロンプト変更・DBカラム追加を行う際は、スキル `.agents/skills/kakeibo-e2e-and-spec-audit/SKILL.md` を読み込み、仕様ギャップ4点監査（看板と実態・時系列ジャーニー・AI入出力監査・DB非破壊フォールバック）を必ず実施すること。
