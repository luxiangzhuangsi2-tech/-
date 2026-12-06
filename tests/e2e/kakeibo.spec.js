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
});
