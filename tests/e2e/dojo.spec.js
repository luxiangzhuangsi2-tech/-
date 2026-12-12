const { test, expect } = require("@playwright/test");

async function enableLocalMode(page) {
  await page.route("**/config.js*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/javascript; charset=utf-8",
      body: 'window.KAKEIBO_CONFIG = { SUPABASE_URL: "", SUPABASE_ANON_KEY: "" };',
    });
  });
}

test.describe("ペンしろうの毎日IT・Git修行道場 E2Eテスト", () => {
  test.beforeEach(async ({ page }) => {
    page.on("pageerror", (err) => {
      throw new Error(`ページ内でJSエラーが発生しました: ${err.message}`);
    });
    page.on("dialog", async (dialog) => {
      throw new Error(`禁止されているネイティブダイアログ(${dialog.type()})が表示されました: ${dialog.message()}`);
    });
  });

  test("スマホ画面サイズで今日の3問を解答し、自信度・メモ保存・履歴・新問題追加・引継ぎができる", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enableLocalMode(page);
    await page.goto("/");

    // 修行道場タブへ切り替え
    await page.locator('.tab-btn[data-tab="dojo"]').click();
    await expect(page.locator("#tab-dojo")).toBeVisible();
    await expect(page.locator(".dojo-title")).toContainText("ペンしろうの毎日IT・Git修行道場");
    await expect(page.locator("#dojo-today-badge")).toContainText("本日 0 / 3 問");
    await expect(page.locator('#tab-dojo svg[aria-label="ペンしろうアイコン"]')).toBeVisible();

    // スマホ横幅オーバーフローがないこと
    const hasOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 2;
    });
    expect(hasOverflow).toBe(false);

    // 4択ボタンの高さが 56px 以上あること
    const firstChoice = page.locator("[data-dojo-choice='0']");
    const box = await firstChoice.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(56);

    // ヒント開閉
    await page.locator("#dojo-toggle-hint").click();
    await expect(page.locator(".dojo-hint-body")).toBeVisible();

    // 第1問（Git）を解答 → 自信度1（あやしい）＆メモ保存 → 次へ進む
    await firstChoice.click();
    await expect(page.locator(".dojo-result-banner")).toBeVisible();
    await expect(page.locator(".dojo-explanation")).toContainText("【事実】");
    await page.locator('[data-dojo-conf="1"]').click();
    await page.locator("#dojo-note-input").fill("git initを覚えたぞ");
    await page.locator("#dojo-save-note").click();
    await expect(page.locator("#dojo-today-badge")).toContainText("本日 1 / 3 問");

    await page.locator("#dojo-next-btn").click();

    // 第2問（IT用語）を解答 → 次へ進む
    await expect(page.locator('.dojo-q-tab[data-dojo-qtype="it"]')).toHaveClass(/active/);
    await page.locator("[data-dojo-choice='1']").click();
    await expect(page.locator("#dojo-today-badge")).toContainText("本日 2 / 3 問");
    await page.locator("#dojo-next-btn").click();

    // 第3問（英単語）を解答 → 結果画面へ
    await expect(page.locator('.dojo-q-tab[data-dojo-qtype="en"]')).toHaveClass(/active/);
    await page.locator("[data-dojo-choice='2']").click();
    await expect(page.locator("#dojo-today-badge")).toContainText("本日 3 / 3 問");
    await page.locator("#dojo-next-btn").click();

    // 学習履歴・正答率画面の検証
    await expect(page.locator('.dojo-subnav-btn[data-dojo-subtab="history"]')).toHaveClass(/active/);
    await expect(page.locator(".dojo-kpi-grid")).toContainText("3");
    await expect(page.locator(".dojo-step-list")).toContainText("1. Gitの基本");

    // 弱点・復習ピックアップに自信度1のGit問題が表示され、再挑戦でジャンプできる
    await expect(page.locator(".dojo-history-list")).toContainText("git initを覚えたぞ");
    await page.locator("[data-dojo-jump]").first().click();
    await expect(page.locator('.dojo-subnav-btn[data-dojo-subtab="quiz"]')).toHaveClass(/active/);

    // 引越し・設定画面で新問題3問追加とエクスポート・インポートを確認
    await page.locator('.dojo-subnav-btn[data-dojo-subtab="settings"]').click();
    const exportedText = await page.locator("#dojo-export-box").inputValue();
    expect(exportedText.startsWith("PENSHIROU_V3:")).toBe(true);

    // 新しい3問を追加
    await page.locator("#dojo-add-questions").click();
    await expect(page.locator('.dojo-subnav-btn[data-dojo-subtab="quiz"]')).toHaveClass(/active/);
    await expect(page.locator("#dojo-today-badge")).toContainText("本日 0 / 3 問");

    // 引き継ぎ文字列（合体）インポート
    await page.locator('.dojo-subnav-btn[data-dojo-subtab="settings"]').click();
    await page.locator("#dojo-import-box").fill(exportedText);
    await page.locator("#dojo-import-merge").click();
    await expect(page.locator('.dojo-subnav-btn[data-dojo-subtab="history"]')).toHaveClass(/active/);

    // 既存の家計簿タブへ戻っても正常動作すること
    await page.locator('.tab-btn[data-tab="dashboard"]').click();
    await expect(page.locator("#tab-dashboard")).toBeVisible();
  });
});
