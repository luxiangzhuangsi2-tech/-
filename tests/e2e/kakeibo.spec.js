const { test, expect } = require("@playwright/test");

/**
 * テスト用に config.js を空設定へ差し替え、Supabaseログインなしのローカルモードで起動させるヘルパー
 */
async function enableLocalMode(page) {
  await page.route("**/config.js*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/javascript; charset=utf-8",
      body: 'window.KAKEIBO_CONFIG = { SUPABASE_URL: "", SUPABASE_ANON_KEY: "" };',
    });
  });
}

test.describe("家計簿アプリ E2Eテスト", () => {
  test.beforeEach(async ({ page }) => {
    page.on("pageerror", (err) => {
      throw new Error(`ページ内でJSエラーが発生しました: ${err.message}`);
    });
  });

  test("クラウド設定が有効な場合、未ログイン時はログイン画面が表示される", async ({ page }) => {
    await page.goto("/");

    await expect(page.locator("#auth-gate")).toBeVisible();
    await expect(page.locator("#app-shell")).toBeHidden();
    await expect(page.locator("#auth-email")).toBeVisible();
    await expect(page.locator("#auth-password")).toBeVisible();
  });

  test("ローカルモードで起動し、5つのタブを切り替えられる", async ({ page }) => {
    await enableLocalMode(page);
    await page.goto("/");

    await expect(page.locator("#auth-gate")).toBeHidden();
    await expect(page.locator("#app-shell")).toBeVisible();
    await expect(page.locator("#storage-mode-badge")).toContainText("ローカル保存のみ");

    const tabs = [
      { tab: "daily", section: "#tab-daily" },
      { tab: "entry", section: "#tab-entry" },
      { tab: "ai", section: "#tab-ai" },
      { tab: "rules", section: "#tab-rules" },
      { tab: "dashboard", section: "#tab-dashboard" },
    ];

    for (const { tab, section } of tabs) {
      await page.click(`.tab-btn[data-tab="${tab}"]`);
      await expect(page.locator(section)).toHaveClass(/active/);
      await expect(page.locator(section)).toBeVisible();
    }
  });

  test("毎日記録を登録でき、リロード後もデータが保持される", async ({ page }) => {
    await enableLocalMode(page);
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();

    await page.click('.tab-btn[data-tab="daily"]');
    await expect(page.locator("#tab-daily")).toBeVisible();

    const targetMonth = "2026-12";
    const targetDate = "2026-12-06";

    await page.fill("#daily-filter-month", targetMonth);
    await page.fill("#daily-date", targetDate);
    await page.fill("#daily-cash", "1500");
    await page.check('input[name="daily-waste"][value="true"]');
    await expect(page.locator("#daily-waste-amount")).toBeVisible();
    await page.fill("#daily-waste-amount", "350");
    await page.fill("#daily-memo", "E2Eテスト用コンビニ購入");
    await page.click("#btn-daily-save");

    await expect(page.locator("#daily-list-tbody")).toContainText("E2Eテスト用コンビニ購入");
    await expect(page.locator("#daily-list-tbody")).toContainText("1,500");

    // リロードしてもlocalStorageから復元されることを確認
    await page.reload();
    await page.click('.tab-btn[data-tab="daily"]');
    await page.fill("#daily-filter-month", targetMonth);
    await expect(page.locator("#daily-list-tbody")).toContainText("E2Eテスト用コンビニ購入");
  });

  test("月次入力でリアルタイム計算とデータ保存ができる", async ({ page }) => {
    await enableLocalMode(page);
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();

    await page.click('.tab-btn[data-tab="entry"]');
    await expect(page.locator("#tab-entry")).toBeVisible();

    await page.fill("#input-month", "2026-12");
    await page.fill("#in-salary", "200000");
    await page.fill("#in-transport", "5000");
    await page.fill("#out-household", "100000");
    await page.fill("#out-rakuten", "30000");
    await page.fill("#bal-smbc", "500000");
    await page.fill("#bal-resona", "100000");
    await page.fill("#bal-rakuten", "150000");
    await page.fill("#input-memo", "E2E月次テスト");

    // リアルタイム計算バーの確認（収入205,000 / 支出130,000 / 黒字75,000 / 3口座750,000）
    await expect(page.locator("#live-income")).toContainText("205,000");
    await expect(page.locator("#live-expense")).toContainText("130,000");
    await expect(page.locator("#live-balance")).toContainText("75,000");
    await expect(page.locator("#live-assets")).toContainText("750,000");

    await page.click("#btn-save");
    await expect(page.locator("#record-count")).not.toHaveText("0件");
    await expect(page.locator("#tab-entry")).toContainText("2026-12");
  });

  test("設定タブからサンプルデータの復元ができる", async ({ page }) => {
    await enableLocalMode(page);
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();

    page.on("dialog", async (dialog) => {
      await dialog.accept();
    });

    await page.click('.tab-btn[data-tab="rules"]');
    await page.click("#btn-restore-sample");

    await page.click('.tab-btn[data-tab="entry"]');
    await expect(page.locator("#record-count")).not.toHaveText("0件");
  });

  test("週次見直しの今月の目標と来月の目標が分離され、先月の来月目標が自動引き継ぎされる", async ({ page }) => {
    await enableLocalMode(page);
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();

    // 現在表示されている今月と先月を取得
    const currentYm = (await page.locator("#cockpit-month-label").textContent()).trim();
    const [y, m] = currentYm.split("-").map(Number);
    const prevDate = new Date(y, m - 2, 1);
    const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;

    // 1. 先月の「来月の節約目標」を保存する
    await page.click('.tab-btn[data-tab="ai"]');
    await page.fill("#ai-target-month", prevYm);
    await page.fill("#ai-next-goal", "先月決めた目標：今月はコンビニ週2回まで");
    await page.click("#btn-save-ai-report");

    // トップ画面コックピットに先月から引き継がれた目標が表示されること
    await page.click('.tab-btn[data-tab="dashboard"]');
    await expect(page.locator("#cockpit-goal-text")).toContainText("先月決めた目標：今月はコンビニ週2回まで");
    await expect(page.locator("#cockpit-goal-source")).toContainText(`${prevYm}から引継`);

    // 2. 今月のAI分析タブで「今月の目標」を週次見直しとして更新しても、来月の目標には統合されないこと
    await page.click('.tab-btn[data-tab="ai"]');
    await page.fill("#ai-target-month", currentYm);
    await expect(page.locator("#ai-current-goal")).toHaveValue("先月決めた目標：今月はコンビニ週2回まで");
    await expect(page.locator("#ai-next-goal")).toHaveValue("");

    await page.fill("#ai-current-goal", "週次見直し後：今月残りはカフェ0回＆変動費1万円以内");
    await page.fill("#ai-analysis-summary", "【週次チェック】第1週は順調だがカフェ代が増え気味");
    await page.click("#btn-save-ai-report");

    // 来月の目標は空のままで統合されていないこと
    await expect(page.locator("#ai-next-goal")).toHaveValue("");
    await expect(page.locator("#ai-current-goal-source")).toContainText("週次見直し済");

    // トップ画面コックピットに即座に反映されること
    await page.click('.tab-btn[data-tab="dashboard"]');
    await expect(page.locator("#cockpit-goal-text")).toContainText("週次見直し後：今月残りはカフェ0回＆変動費1万円以内");
    await expect(page.locator("#cockpit-goal-source")).toContainText("週次見直し済");

    // 3. 今月の「来月の節約目標」を保存しても、今月の目標が上書きされないこと
    await page.click('.tab-btn[data-tab="ai"]');
    await page.fill("#ai-next-goal", "来月専用の目標：外食を月1万円以内に抑える");
    await page.click("#btn-save-ai-report");

    await expect(page.locator("#ai-current-goal")).toHaveValue("週次見直し後：今月残りはカフェ0回＆変動費1万円以内");
    await expect(page.locator("#ai-next-goal")).toHaveValue("来月専用の目標：外食を月1万円以内に抑える");

    await page.click('.tab-btn[data-tab="dashboard"]');
    await expect(page.locator("#cockpit-goal-text")).toContainText("週次見直し後：今月残りはカフェ0回＆変動費1万円以内");
  });

  test("トップ画面の「週次で見直す」から週次チェックへ遷移し、週次/月末モードを切り替えられる", async ({ page }) => {
    await enableLocalMode(page);
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();

    // トップ画面コックピットから「週次で見直す」をクリック
    await page.click("#btn-cockpit-weekly-review");
    await expect(page.locator("#tab-ai")).toHaveClass(/active/);
    await expect(page.locator('input[name="ai-chat-scope"][value="weekly"]')).toBeChecked();
    await expect(page.locator("#btn-ai-chat-start")).toContainText("週次チェックを始める");
    await expect(page.locator("#btn-ai-chat-finalize")).toContainText("今月の目標を更新する");

    // 月末振り返りモードへ切り替えると文言が切り替わること
    await page.check('input[name="ai-chat-scope"][value="monthly"]');
    await expect(page.locator("#btn-ai-chat-start")).toContainText("月末振り返りを始める");
    await expect(page.locator("#btn-ai-chat-finalize")).toContainText("来月の目標を確定する");
  });

  test("Wealth Day連携: 自由の月数・純資産・個別株・奨学金残高・お金の憲法が連動して表示される", async ({ page }) => {
    await enableLocalMode(page);
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();

    // 月次入力で銀行残高・NISA・個別株・奨学金残高を入力して保存
    await page.click('.tab-btn[data-tab="entry"]');
    await page.fill("#input-month", "2026-12");
    await page.fill("#bal-smbc", "216569");
    await page.fill("#bal-resona", "133010");
    await page.fill("#bal-rakuten", "3308");
    await page.fill("#bal-nisa", "100881");
    await page.fill("#bal-stock", "20000");
    await page.fill("#bal-scholarship-debt", "4265222");
    await page.click("#btn-save");

    // 年次分析タブで自由の月数・286万円達成率・純資産・投資配分が即時反映されること
    await page.click('.tab-btn[data-tab="dashboard"]');
    await expect(page.locator("#wealth-runway-months")).toContainText("2.1 ヶ月");
    await expect(page.locator("#wealth-enough-pct")).toContainText("12.3 %");
    await expect(page.locator("#wealth-gross-assets")).toContainText("473,768");
    await expect(page.locator("#wealth-scholarship-debt")).toContainText("4,265,222");
    await expect(page.locator("#wealth-net-worth")).toContainText("-¥3,791,454");
    await expect(page.locator("#wealth-invest-status")).toContainText("上限20%以内");

    // 設定タブに「4. 自分用お金の憲法」が表示されること
    await page.click('.tab-btn[data-tab="rules"]');
    await expect(page.locator("#tab-rules")).toContainText("自分用お金の憲法");
    await expect(page.locator("#tab-rules")).toContainText("286万円");
  });

  test("生活ハブタブで報告チャット・在庫ジャンル追加・4人分献立が動作すること", async ({ page }) => {
    await enableLocalMode(page);
    await page.goto("/?view=hub");

    // ?view=hub で生活ハブタブが自動表示されること
    await expect(page.locator("#tab-life-hub")).toHaveClass(/active/);

    // 報告チャットへ移動してクイック送信
    await page.click('.lh-subnav-btn[data-subview="chat"]');
    await page.click('[data-lh-quick-chat="牛乳なくなった、卵2個使った"]');
    await expect(page.locator("#lh-chat-messages")).toContainText("牛乳 → 0");
    await expect(page.locator("#lh-chat-messages")).toContainText("卵 を -2");

    // 在庫・献立ビューでジャンル追加と4人分表示を確認
    await page.click('.lh-subnav-btn[data-subview="life"]');
    await expect(page.locator("#lh-stat-dinner-label")).toContainText("4人分");
    await page.fill("#lh-new-genre-name", "飲み物");
    await page.click('#lh-add-genre-form button[type="submit"]');
    await expect(page.locator("#lh-genre-pills")).toContainText("飲み物");
  });
});
