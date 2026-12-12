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

test("Edge Function 契約チェック: 3モード実装とOCR非破壊・集計行除外仕様の維持", () => {
  const fnCode = fs.readFileSync(
    path.join(rootDir, "supabase/functions/analyze-kakeibo/index.ts"),
    "utf8"
  );
  assert.match(fnCode, /mode === "chat"/);
  assert.match(fnCode, /mode === "finalize"/);
  assert.match(fnCode, /existingReport\?\.analysis_summary/);
  assert.match(fnCode, /existingReport\?\.next_month_goal/);
  assert.match(fnCode, /回数指定払い/);
  assert.match(fnCode, /isSummaryRow/);
});

test("実スクショ回帰(PayPayカード IMG_9031): 小計行の除外と9件=12,940円の検算", () => {
  const paypayRaw = [
    { date: "2026/9/30", card: "PayPayカード", merchant: "ソフトバンクM", amount: 8555, category: "固定費" },
    { date: "2026/10/13", card: "PayPayクレジット", merchant: "ボヌール", amount: 670, category: "食費" },
    { date: "2026/10/16", card: "PayPayクレジット", merchant: "リヨンセレブ", amount: 378, category: "食費" },
    { date: "2026/10/19", card: "PayPayクレジット", merchant: "リヨンセレブ", amount: 799, category: "食費" },
    { date: "2026/10/25", card: "PayPayクレジット", merchant: "Google（再計算）", amount: 178, category: "趣味" },
    { date: "2026/10/26", card: "PayPayクレジット", merchant: "クレープマン89", amount: 720, category: "食費" },
    { date: "2026/10/26", card: "PayPayクレジット", merchant: "PayPayほけん", amount: 140, category: "固定費" },
    { date: "2026/10/28", card: "PayPayクレジット", merchant: "リヨンセレブ", amount: 620, category: "食費" },
    { date: "2026/10/30", card: "PayPayクレジット", merchant: "クレープマン89", amount: 880, category: "食費" },
    // 誤って小計行が抽出されても除外されること
    { date: "", card: "PayPayカード", merchant: "回数指定払い小計", amount: 12940, category: "その他" },
  ];
  const res = logic.mergeCardItems({
    existingItems: [],
    newItems: paypayRaw,
    cardHint: "auto",
    append: false,
    fallbackMonth: "2026-11",
  });
  assert.equal(res.cardItems.length, 9);
  assert.equal(res.paypayTotal, 12940);
});

test("実スクショ回帰(楽天カード IMG_9043-9047): 日付なし明細・同店複数回・キャンセル(-2,127円)の検算", () => {
  const rakutenPages = [
    // IMG_9043 (8,099円: 先頭3件は日付なし)
    [
      { date: "", card: "楽天カード", merchant: "マイバスケット", amount: 128, category: "食費" },
      { date: "", card: "楽天カード", merchant: "ローソン", amount: 173, category: "食費" },
      { date: "", card: "楽天カード", merchant: "マクドナルドモバイルオーダー", amount: 650, category: "食費" },
      { date: "2026/10/24", card: "楽天カード", merchant: "モバイルスイカ", amount: 1000, category: "交通費" },
      { date: "2026/10/24", card: "楽天カード", merchant: "ファミリーマート", amount: 250, category: "食費" },
      { date: "2026/10/24", card: "楽天カード", merchant: "Suicaチャージ（楽天ペイ）", amount: 5000, category: "交通費" },
      { date: "2026/10/23", card: "楽天カード", merchant: "マクドナルドモバイルオーダー", amount: 650, category: "食費" },
      { date: "2026/10/22", card: "楽天カード", merchant: "ローソン", amount: 248, category: "食費" },
    ],
    // IMG_9044 (22,825円)
    [
      { date: "2026/10/22", card: "楽天カード", merchant: "エキュートエディションユウラク", amount: 389, category: "食費" },
      { date: "2026/10/21", card: "楽天カード", merchant: "ギンマサウメヤシキテン/NFC", amount: 825, category: "食費" },
      { date: "2026/10/18", card: "楽天カード", merchant: "メンズダツモウシエ-ビーズ", amount: 13980, category: "美容" },
      { date: "2026/10/18", card: "楽天カード", merchant: "シャトレーゼ", amount: 623, category: "食費" },
      { date: "2026/10/16", card: "楽天カード", merchant: "ギンマサウメヤシキテン/NFC", amount: 825, category: "食費" },
      { date: "2026/10/16", card: "楽天カード", merchant: "楽天証券投信積立0.5%~", amount: 6000, category: "投資" },
      { date: "2026/10/15", card: "楽天カード", merchant: "セブン-イレブン", amount: 183, category: "食費" },
    ],
    // IMG_9045 (10,852円)
    [
      { date: "2026/10/14", card: "楽天カード", merchant: "クラシックカマタ", amount: 3900, category: "交際費" },
      { date: "2026/10/14", card: "楽天カード", merchant: "バーガーキング", amount: 820, category: "食費" },
      { date: "2026/10/14", card: "楽天カード", merchant: "ファミリーマート", amount: 258, category: "食費" },
      { date: "2026/10/12", card: "楽天カード", merchant: "ニューデイズ キオスク", amount: 108, category: "食費" },
      { date: "2026/10/11", card: "楽天カード", merchant: "Suicaチャージ（楽天ペイ）", amount: 5000, category: "交通費" },
      { date: "2026/10/08", card: "楽天カード", merchant: "dアニメストア（月額）", amount: 660, category: "趣味" },
      { date: "2026/10/07", card: "楽天カード", merchant: "マイバスケット", amount: 106, category: "食費" },
    ],
    // IMG_9046 (8,460円)
    [
      { date: "2026/10/07", card: "楽天カード", merchant: "グランデュオカマタ", amount: 230, category: "食費" },
      { date: "2026/10/05", card: "楽天カード", merchant: "AMAZON.CO.JP", amount: 868, category: "日用品" },
      { date: "2026/10/05", card: "楽天カード", merchant: "アーティスト・サイト", amount: 550, category: "趣味" },
      { date: "2026/10/05", card: "楽天カード", merchant: "グランデュオカマタ", amount: 294, category: "食費" },
      { date: "2026/10/02", card: "楽天カード", merchant: "ローソン", amount: 118, category: "食費" },
      { date: "2026/10/01", card: "楽天カード", merchant: "AMZ*MTMEN.JP", amount: 1400, category: "日用品" },
      { date: "2026/10/01", card: "楽天カード", merchant: "Suicaチャージ（楽天ペイ）", amount: 5000, category: "交通費" },
    ],
    // IMG_9047 (キャンセル -2,127円)
    [
      { date: "2026/11/23", card: "楽天カード", merchant: "GOOGLE PLAY JAPAN", amount: -2127, category: "趣味" },
    ],
  ];

  let acc = [];
  let lastRes = null;
  rakutenPages.forEach((page, i) => {
    lastRes = logic.mergeCardItems({
      existingItems: acc,
      newItems: page,
      cardHint: "rakuten",
      append: i > 0,
      fallbackMonth: "2026-11",
    });
    acc = lastRes.cardItems;
  });

  // 29件 + キャンセル1件 = 30件、合計 50,236 - 2,127 = 48,109円
  assert.equal(lastRes.cardItems.length, 30);
  assert.equal(lastRes.rakutenTotal, 48109);
});

test("固定費マスタ初期値検算: 基本固定費129,865円・カード通常枠42,000円・月額計171,865円・年払い14,500円", () => {
  const masters = logic.DEFAULT_FIXED_COST_MASTERS;
  assert.equal(masters.length, 9);
  const sum = logic.summarizeFixedCostMasters(masters);
  assert.equal(sum.fixedBaseTotal, 129865);
  assert.equal(sum.cardBudgetTotal, 42000);
  assert.equal(sum.monthlyBaselineTotal, 171865);
  assert.equal(sum.annualSpotTotal, 14500);
});

test("AI分析コンテキスト連携チェック: fixedCostMasters・accountRules・spotMemo が連携されていること", () => {
  const appJs = fs.readFileSync(path.join(rootDir, "app.js"), "utf8");
  const fnCode = fs.readFileSync(path.join(rootDir, "supabase/functions/analyze-kakeibo/index.ts"), "utf8");
  assert.match(appJs, /fixedCostMasters/);
  assert.match(appJs, /fixedCostSummary/);
  assert.match(appJs, /accountRules/);
  assert.match(appJs, /outSpotMemo/);
  assert.match(fnCode, /fixedCostMasters/);
  assert.match(fnCode, /spotMemo/);
});

test("固定費マスタ→月次入力コピー: 初期マスタが家計・奨学金・楽天カード・PayPayカードへ正しく振り分けられること", () => {
  const mapped = logic.mapFixedCostMastersToMonthlyExpense(logic.DEFAULT_FIXED_COST_MASTERS);
  assert.equal(mapped.household, 100000);
  assert.equal(mapped.scholarship, 26000);
  assert.equal(mapped.rakutenCard, 42000);
  assert.equal(mapped.paypayCard, 3865);
  assert.equal(mapped.spot, 0);
  assert.equal(mapped.total, 171865);
  assert.equal(mapped.copiedCount, 8);
  assert.equal(mapped.skippedAnnualCount, 1);
});

test("固定費マスタ→月次入力コピー: カスタム月額固定費はその他欄＋メモに反映され、年払いは除外されること", () => {
  const mapped = logic.mapFixedCostMastersToMonthlyExpense([
    { categoryGroup: "基本生活費・固定費", name: "家計", budgetAmount: 100000, cycle: "毎月", paymentMethod: "三井住友銀行" },
    { categoryGroup: "基本生活費・固定費", name: "ジム会費", budgetAmount: 7700, cycle: "毎月", paymentMethod: "口座振替" },
    { categoryGroup: "カード通常枠", name: "サブスク", budgetAmount: 1200, cycle: "毎月", paymentMethod: "PayPayカード" },
    { categoryGroup: "別枠（スポット年払い）", name: "年額ソフト", budgetAmount: 15000, cycle: "年1回", paymentMethod: "スポット年払い" },
  ]);
  assert.equal(mapped.household, 100000);
  assert.equal(mapped.paypayCard, 1200);
  assert.equal(mapped.spot, 7700);
  assert.equal(mapped.spotMemo, "ジム会費");
  assert.equal(mapped.total, 108900);
  assert.equal(mapped.skippedAnnualCount, 1);
});

test("NISA保存フォールバック: spot_memoとnisa列が両方未作成でも段階的にフォールバックできること", () => {
  const step1 = logic.resolveMonthlyUpsertFallback(
    "Could not find the 'spot_memo' column of 'monthly_records' in the schema cache",
    { includeNisa: true, includeSpotMemo: true }
  );
  assert.deepEqual(step1, { shouldRetry: true, includeNisa: true, includeSpotMemo: false });

  const step2 = logic.resolveMonthlyUpsertFallback(
    "Could not find the 'nisa_balance' column of 'monthly_records' in the schema cache",
    { includeNisa: step1.includeNisa, includeSpotMemo: step1.includeSpotMemo }
  );
  assert.deepEqual(step2, { shouldRetry: true, includeNisa: false, includeSpotMemo: false });

  const unrelated = logic.resolveMonthlyUpsertFallback("JWT expired", { includeNisa: true, includeSpotMemo: true });
  assert.equal(unrelated.shouldRetry, false);
});

test("NISA読込マージ: DBにNISA列がない場合はローカル保存値を復元し、列追加後は自動バックフィル対象になること", () => {
  const noCol = logic.mergeMonthlyNisaFromRow(
    { month: "2026-11", smbc_balance: 50000 },
    { nisaPrincipal: 60000, nisaBalance: 65000, pendingSync: true }
  );
  assert.deepEqual(noCol, {
    nisaPrincipal: 60000,
    nisaBalance: 65000,
    dbHasNisaColumns: false,
    needsBackfill: false,
  });

  const backfill = logic.mergeMonthlyNisaFromRow(
    { month: "2026-11", nisa_principal: 0, nisa_balance: 0 },
    { nisaPrincipal: 60000, nisaBalance: 65000, pendingSync: true }
  );
  assert.deepEqual(backfill, {
    nisaPrincipal: 60000,
    nisaBalance: 65000,
    dbHasNisaColumns: true,
    needsBackfill: true,
  });

  const fromDb = logic.mergeMonthlyNisaFromRow(
    { month: "2026-11", nisa_principal: 70000, nisa_balance: 78000 },
    { nisaPrincipal: 60000, nisaBalance: 65000, pendingSync: true }
  );
  assert.deepEqual(fromDb, {
    nisaPrincipal: 70000,
    nisaBalance: 78000,
    dbHasNisaColumns: true,
    needsBackfill: false,
  });

  const intentionalZero = logic.mergeMonthlyNisaFromRow(
    { month: "2026-11", nisa_principal: 0, nisa_balance: 0 },
    { nisaPrincipal: 60000, nisaBalance: 65000, pendingSync: false }
  );
  assert.deepEqual(intentionalZero, {
    nisaPrincipal: 0,
    nisaBalance: 0,
    dbHasNisaColumns: true,
    needsBackfill: false,
  });
});

test("getNextMonthString: 年またぎを含めて翌月を正しく返す", () => {
  assert.equal(logic.getNextMonthString("2026-11"), "2026-12");
  assert.equal(logic.getNextMonthString("2026-12"), "2027-01");
  assert.equal(logic.getNextMonthString("invalid"), "");
});

test("summarizeWeeklyDaily: 日次記録を第1〜5週ごとに正しく集計する", () => {
  const daily = [
    { date: "2026-12-01", cashAmount: 1000, isWasteful: false, wasteAmount: 0 },
    { date: "2026-12-07", cashAmount: 500, isWasteful: true, wasteAmount: 200 },
    { date: "2026-12-15", cashAmount: 2000, isWasteful: true, wasteAmount: 800 },
    { date: "2026-12-30", cashAmount: 300, isWasteful: false, wasteAmount: 0 },
    { date: "2026-11-20", cashAmount: 9999, isWasteful: true, wasteAmount: 999 },
  ];
  const res = logic.summarizeWeeklyDaily(daily, "2026-12");
  assert.equal(res.totalCash, 3800);
  assert.equal(res.totalWaste, 1000);
  assert.equal(res.totalCount, 4);
  assert.equal(res.weeks[0].cashTotal, 1500);
  assert.equal(res.weeks[0].wasteTotal, 200);
  assert.equal(res.weeks[2].cashTotal, 2000);
  assert.equal(res.weeks[4].cashTotal, 300);
});

test("calcCardFixedVsVariable: 固定費・サブスク分と実質変動費を切り分ける", () => {
  const items = [
    { merchant: "楽天モバイル", category: "固定費", amount: 3865 },
    { merchant: "Amazonプライム", category: "サブスク・固定費", amount: 600 },
    { merchant: "スーパーマーケット", category: "食費", amount: 5200 },
    { merchant: "カフェ", category: "外食・カフェ", amount: 800 },
  ];
  const masters = [
    { name: "携帯電話", payment_method: "楽天カード", category_group: "基本生活費・固定費" },
  ];
  const bd = logic.calcCardFixedVsVariable(items, masters);
  assert.equal(bd.fixedTotal, 4465);
  assert.equal(bd.variableTotal, 6000);
  assert.equal(bd.total, 10465);
});

test("summarizeWeeklyCard: クレカ明細を第1〜5週の変動費・固定費に集計する", () => {
  const items = [
    { date: "2026-12-02", merchant: "スーパー", category: "食費", amount: 3000 },
    { date: "2026-12-05", merchant: "携帯", category: "固定費", amount: 3865 },
    { date: "2026-12-16", merchant: "Amazon", category: "日用品", amount: 2500 },
    { date: "", merchant: "速報分", category: "その他", amount: 1000 },
  ];
  const res = logic.summarizeWeeklyCard(items, [], "2026-12");
  assert.equal(res.weeks[0].variableTotal, 3000);
  assert.equal(res.weeks[0].fixedTotal, 3865);
  assert.equal(res.weeks[2].variableTotal, 2500);
  assert.equal(res.undatedVariable, 1000);
  assert.equal(res.totalVariable, 6500);
  assert.equal(res.totalFixed, 3865);
});

test("resolveCurrentMonthGoal: 当月の今月目標を最優先し、未設定時は先月の来月目標を引き継ぎ、当月の来月目標は混ぜない", () => {
  // 1. 先月の next_month_goal が今月の目標に自動引き継ぎされる
  const inherited = logic.resolveCurrentMonthGoal(
    [
      { month: "2026-11", next_month_goal: "12月はコンビニ週2回まで" },
      { month: "2026-12", next_month_goal: "1月は外食1万円以内" },
    ],
    "2026-12"
  );
  assert.deepEqual(inherited, {
    goal: "12月はコンビニ週2回まで",
    source: "prev_month_next_goal",
    sourceMonth: "2026-11",
  });

  // 2. 当月の current_month_goal を週次見直しで更新すると最優先で返り、来月目標と混ざらない
  const updated = logic.resolveCurrentMonthGoal(
    [
      { month: "2026-11", next_month_goal: "12月はコンビニ週2回まで" },
      { month: "2026-12", current_month_goal: "12月残り2週間はカフェ0回・変動費残り1万円以内", next_month_goal: "1月は外食1万円以内" },
    ],
    "2026-12"
  );
  assert.deepEqual(updated, {
    goal: "12月残り2週間はカフェ0回・変動費残り1万円以内",
    source: "current_month",
    sourceMonth: "2026-12",
  });

  // 3. 先月が空で当月に next_month_goal のみある場合、当月の来月目標を今月の目標に混ぜない
  const noMix = logic.resolveCurrentMonthGoal(
    [{ month: "2026-12", next_month_goal: "1月は外食1万円以内" }],
    "2026-12"
  );
  assert.deepEqual(noMix, {
    goal: "",
    source: "none",
    sourceMonth: "",
  });
});

test("resolveDefaultChatScope: 今月24日までは週次チェック、25日以降や過去月は月末振り返りをデフォルトにする", () => {
  assert.equal(logic.resolveDefaultChatScope("2026-12", "2026-12-06"), "weekly");
  assert.equal(logic.resolveDefaultChatScope("2026-12", "2026-12-24"), "weekly");
  assert.equal(logic.resolveDefaultChatScope("2026-12", "2026-12-25"), "monthly");
  assert.equal(logic.resolveDefaultChatScope("2026-11", "2026-12-06"), "monthly");
});

test("resolveAiReportUpsertFallback: current_month_goal 列未作成時のみリトライする", () => {
  const missing = logic.resolveAiReportUpsertFallback(
    "Could not find the 'current_month_goal' column of 'ai_reports' in the schema cache",
    { includeCurrentGoal: true }
  );
  assert.deepEqual(missing, { shouldRetry: true, includeCurrentGoal: false });

  const alreadyOff = logic.resolveAiReportUpsertFallback(
    "Could not find the 'current_month_goal' column of 'ai_reports' in the schema cache",
    { includeCurrentGoal: false }
  );
  assert.equal(alreadyOff.shouldRetry, false);

  const other = logic.resolveAiReportUpsertFallback("permission denied", { includeCurrentGoal: true });
  assert.equal(other.shouldRetry, false);
});

test("週次チェック＆今月目標分離の契約チェック: AIコンテキストとEdge Functionが週次/月末を分離していること", () => {
  const appJs = fs.readFileSync(path.join(rootDir, "app.js"), "utf8");
  const fnCode = fs.readFileSync(path.join(rootDir, "supabase/functions/analyze-kakeibo/index.ts"), "utf8");

  // app.js の AIコンテキストに今月の目標と週次進捗が渡されていること
  assert.match(appJs, /currentMonthGoal/);
  assert.match(appJs, /weeklyDaily/);
  assert.match(appJs, /weeklyCard/);
  assert.match(appJs, /cardBudgetStatus/);
  assert.match(appJs, /monthProgress/);

  // Edge Function が chatScope === "weekly" を分岐し、週次確定時に next_month_goal を保持して current_month_goal を更新すること
  assert.match(fnCode, /chatScope === "weekly"/);
  assert.match(fnCode, /current_month_goal/);
  assert.match(fnCode, /isWeeklyScope\s*\?\s*String\(existingReport\?\.next_month_goal/);
  assert.match(fnCode, /wealthConstitution/);
  assert.match(fnCode, /wealthMetrics/);
});

test("calcWealthMetrics: 自由の月数・286万達成率・バケツ・純資産・投資20%上限を正しく計算する", () => {
  const m = logic.calcWealthMetrics({
    balances: {
      smbc: 216569,
      resona: 133010,
      rakuten: 3308,
      nisaBalance: 100881,
      stockBalance: 20000,
      scholarshipDebt: 4265222,
    },
  });
  assert.equal(m.cashTotal, 352887);
  assert.equal(m.runwayMonths, 2.1);
  assert.equal(m.enoughPercent, 12.3);
  assert.equal(m.defenseBucket, 352887);
  assert.equal(m.travelBucket, 0);
  assert.equal(m.grossAssets, 473768);
  assert.equal(m.netWorth, 473768 - 4265222);
  assert.equal(m.isConvictionOverLimit, false);

  const over = logic.calcWealthMetrics({
    balances: { smbc: 2860000, resona: 0, rakuten: 0, nisaBalance: 70000, stockBalance: 30000, scholarshipDebt: 0 },
  });
  assert.equal(over.enoughPercent, 100);
  assert.equal(over.defenseBucket, 1360000);
  assert.equal(over.travelBucket, 1500000);
  assert.equal(over.convictionPercent, 30);
  assert.equal(over.isConvictionOverLimit, true);
});

test("getUpcomingSpecialEvents: 当月以降の直近特別支出を昇順で取得する", () => {
  const events = [
    { target_month: "2026-10", title: "過去イベント", estimated_amount: 5000 },
    { target_month: "2027-10", title: "Google AIプロ", estimated_amount: 14500 },
    { target_month: "2026-12", title: "年末予備費", estimated_amount: 20000 },
  ];
  const res = logic.getUpcomingSpecialEvents(events, "2026-12", 2);
  assert.equal(res.length, 2);
  assert.equal(res[0].title, "年末予備費");
  assert.equal(res[1].title, "Google AIプロ");
});

test("Wealth V6保存フォールバック＆読込マージ: stock_balance/scholarship_debt列が未作成でもエラー停止せず退避・バックフィルできること", () => {
  const step1 = logic.resolveMonthlyWealthUpsertFallback(
    "Could not find the 'stock_balance' column of 'monthly_records' in the schema cache",
    { includeNisa: true, includeSpotMemo: true, includeWealthV6: true }
  );
  assert.deepEqual(step1, {
    shouldRetry: true,
    includeNisa: true,
    includeSpotMemo: true,
    includeWealthV6: false,
  });

  const noCol = logic.mergeMonthlyWealthFromRow(
    { month: "2026-12", smbc_balance: 200000 },
    { stockBalance: 18000, scholarshipDebt: 4200000, pendingSync: true }
  );
  assert.deepEqual(noCol, {
    stockBalance: 18000,
    scholarshipDebt: 4200000,
    dbHasWealthColumns: false,
    needsBackfill: false,
  });

  const backfill = logic.mergeMonthlyWealthFromRow(
    { month: "2026-12", stock_balance: 0, scholarship_debt: 0 },
    { stockBalance: 18000, scholarshipDebt: 4200000, pendingSync: true }
  );
  assert.deepEqual(backfill, {
    stockBalance: 18000,
    scholarshipDebt: 4200000,
    dbHasWealthColumns: true,
    needsBackfill: true,
  });
});





