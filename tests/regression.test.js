const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const logic = require("../kakeibo-logic.js");
const rootDir = path.resolve(__dirname, "..");

test("toSignedInt: 正負の整数・通貨文字列を正しく変換する", () => {
  assert.equal(logic.toSignedInt(1500), 1500);
  assert.equal(logic.toSignedInt(-1500), -1500);
  assert.equal(logic.toSignedInt("¥12,345"), 12345);
  assert.equal(logic.toSignedInt("-1,500円"), -1500);
  assert.equal(logic.toSignedInt(""), 0);
  assert.equal(logic.toSignedInt(null), 0);
});

test("normalizeCardDate: 表記揺れを YYYY-MM-DD に揃える", () => {
  assert.equal(logic.normalizeCardDate("2026-11-5", "2026-11"), "2026-11-05");
  assert.equal(logic.normalizeCardDate("2026/11/05", "2026-11"), "2026-11-05");
  assert.equal(logic.normalizeCardDate("11/5", "2026-11"), "2026-11-05");
  assert.equal(logic.normalizeCardDate("11月5日", "2026-11"), "2026-11-05");
});

test("dedupeCardItems: 日付フォーマット違いの重複明細を排除する", () => {
  const items = [
    { date: "2026-11-05", card: "楽天カード", merchant: "Amazon", amount: 3200, category: "日用品" },
    { date: "11/5", card: "楽天", merchant: "Amazon ", amount: "3,200", category: "日用品" },
    { date: "11/5", card: "楽天カード", merchant: "Amazon", amount: -3200, category: "日用品" },
  ];
  const deduped = logic.dedupeCardItems(items, "2026-11");
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].amount, 3200);
  assert.equal(deduped[1].amount, -3200);
});

test("calcCardTotals: キャンセル・返金による0円相殺を正しく計算する", () => {
  const items = [
    { card: "楽天カード", amount: 1500 },
    { card: "楽天カード", amount: -1500 },
    { card: "PayPayカード", amount: 4200 },
    { card: "PayPayカード", amount: -200 },
  ];
  const totals = logic.calcCardTotals(items);
  assert.equal(totals.rakutenTotal, 0);
  assert.equal(totals.paypayTotal, 4000);
});

test("mergeCardItems: 複数スクショ append 時の重複排除と片側カード保持", () => {
  const step1 = logic.mergeCardItems({
    existingItems: [],
    newItems: [
      { date: "11/01", card: "楽天カード", merchant: "スーパーA", amount: 2000 },
      { date: "11/02", card: "楽天カード", merchant: "コンビニB", amount: 500 },
    ],
    cardHint: "rakuten",
    append: false,
    fallbackMonth: "2026-11",
  });
  assert.equal(step1.rakutenTotal, 2500);

  // 2枚目スクショに1枚目の末尾が重複して写っているケース
  const step2 = logic.mergeCardItems({
    existingItems: step1.cardItems,
    newItems: [
      { date: "2026-11-02", card: "楽天カード", merchant: "コンビニB", amount: 500 },
      { date: "11/03", card: "楽天カード", merchant: "ドラッグストアC", amount: 1200 },
    ],
    cardHint: "rakuten",
    append: true,
    fallbackMonth: "2026-11",
  });
  assert.equal(step2.cardItems.length, 3);
  assert.equal(step2.rakutenTotal, 3700);

  // PayPayだけ更新しても楽天明細が消えないこと
  const step3 = logic.mergeCardItems({
    existingItems: step2.cardItems,
    newItems: [{ date: "11/10", card: "PayPayカード", merchant: "カフェD", amount: 800 }],
    cardHint: "paypay",
    append: false,
    fallbackMonth: "2026-11",
  });
  assert.equal(step3.cardItems.length, 4);
  assert.equal(step3.rakutenTotal, 3700);
  assert.equal(step3.paypayTotal, 800);
});

test("getPrevMonthString: 年またぎを含む前月計算", () => {
  assert.equal(logic.getPrevMonthString("2026-11"), "2026-10");
  assert.equal(logic.getPrevMonthString("2026-01"), "2025-12");
});

test("静的チェック: JSファイルの構文エラーがないこと", () => {
  execFileSync("node", ["--check", path.join(rootDir, "kakeibo-logic.js")]);
  execFileSync("node", ["--check", path.join(rootDir, "app.js")]);
});

test("DOM整合性チェック: app.js が参照する主要IDが index.html に存在すること", () => {
  const html = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(rootDir, "app.js"), "utf8");
  const idMatches = [...appJs.matchAll(/\$\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(idMatches.length > 20, "ID参照が抽出できること");
  for (const id of idMatches) {
    assert.ok(html.includes(`id="${id}"`), `index.html に id="${id}" が存在すること`);
  }
});

test("Edge Function 契約チェック: 3モード実装とOCR非破壊仕様の維持", () => {
  const fnCode = fs.readFileSync(
    path.join(rootDir, "supabase/functions/analyze-kakeibo/index.ts"),
    "utf8"
  );
  assert.match(fnCode, /mode === "chat"/);
  assert.match(fnCode, /mode === "finalize"/);
  assert.match(fnCode, /existingReport\?\.analysis_summary/);
  assert.match(fnCode, /existingReport\?\.next_month_goal/);
});
