/**
 * 長期家計分析・資産推移Webアプリ メインスクリプト
 * - config.js に Supabase 設定がない場合：ブラウザの localStorage のみに保存（外部送信なし）
 * - config.js に Supabase 設定がある場合：ログイン後に Supabase DB と自動同期
 */

(() => {
  "use strict";

  // localStorage 保存用キー
  const STORAGE_KEY = "kakeibo_monthly_records_v1";
  const DAILY_STORAGE_KEY = "kakeibo_daily_records_v1";
  const AI_REPORTS_STORAGE_KEY = "kakeibo_ai_reports_v1";
  const INIT_FLAG_KEY = "kakeibo_initialized_v1";

  // 想定基準値（ルールに基づく目安）
  const BASELINE_EXPENSE = 171865;
  const HOUSEHOLD_BUDGET = 100000;

  // 動作確認用の初期サンプルデータ（1件）
  const SAMPLE_RECORDS = [
    {
      month: "2026-11",
      income: {
        salary: 200000,
        transport: 6000,
        other: 0,
      },
      expense: {
        household: 100000,
        scholarship: 25000,
        rakutenCard: 30000,
        paypayCard: 12000,
        spot: 0,
      },
      balances: {
        smbc: 50000,
        resona: 100000,
        rakuten: 42000,
      },
      memo: "サンプルデータ（後から実際の確定値に上書き可能）",
      updatedAt: new Date().toISOString(),
    },
  ];

  // アプリケーション状態
  let records = [];
  let dailyRecords = [];
  let aiReports = [];
  let aiUsageLogs = [];
  let selectedAiImages = [];
  let monthlyChartInstance = null;
  let assetsChartInstance = null;

  // Supabase クライアント状態
  let supabaseClient = null;
  let currentUser = null;
  let isCloudMode = false;

  // DOM要素キャッシュ
  const el = {
    storageModeBadge: document.getElementById("storage-mode-badge"),
    btnLogout: document.getElementById("btn-logout"),
    authGate: document.getElementById("auth-gate"),
    authForm: document.getElementById("auth-form"),
    authEmail: document.getElementById("auth-email"),
    authPassword: document.getElementById("auth-password"),
    authError: document.getElementById("auth-error"),
    appShell: document.getElementById("app-shell"),

    tabBtns: document.querySelectorAll(".tab-btn"),
    tabContents: document.querySelectorAll(".tab-content"),
    analysisYear: document.getElementById("analysis-year"),
    chartYearLabel: document.getElementById("chart-year-label"),

    // 年次KPI
    kpiAnnualIncome: document.getElementById("kpi-annual-income"),
    kpiIncomeAvg: document.getElementById("kpi-income-avg"),
    kpiAnnualExpense: document.getElementById("kpi-annual-expense"),
    kpiExpenseAvg: document.getElementById("kpi-expense-avg"),
    kpiAnnualBalance: document.getElementById("kpi-annual-balance"),
    kpiSavingsRate: document.getElementById("kpi-savings-rate"),
    kpiLatestAssets: document.getElementById("kpi-latest-assets"),
    kpiLatestMonth: document.getElementById("kpi-latest-month"),
    yearlyTbody: document.getElementById("yearly-comparison-tbody"),

    // 毎日の記録（日次）
    dailyFilterMonth: document.getElementById("daily-filter-month"),
    dailyKpiCash: document.getElementById("daily-kpi-cash"),
    dailyKpiCashSub: document.getElementById("daily-kpi-cash-sub"),
    dailyKpiCount: document.getElementById("daily-kpi-count"),
    dailyKpiWasteCount: document.getElementById("daily-kpi-waste-count"),
    dailyKpiCleanRate: document.getElementById("daily-kpi-clean-rate"),
    dailyFormTitle: document.getElementById("daily-form-title"),
    dailyForm: document.getElementById("daily-form"),
    dailyEditId: document.getElementById("daily-edit-id"),
    dailyDate: document.getElementById("daily-date"),
    dailyCash: document.getElementById("daily-cash"),
    dailyMemo: document.getElementById("daily-memo"),
    btnDailyReset: document.getElementById("btn-daily-reset"),
    dailyRecordCount: document.getElementById("daily-record-count"),
    dailyListTbody: document.getElementById("daily-list-tbody"),

    // 月次入力フォーム・一覧
    monthlyListTbody: document.getElementById("monthly-list-tbody"),
    recordCount: document.getElementById("record-count"),
    form: document.getElementById("monthly-form"),
    formTitle: document.getElementById("form-title"),
    btnResetForm: document.getElementById("btn-reset-form"),
    inputMonth: document.getElementById("input-month"),
    inSalary: document.getElementById("in-salary"),
    inTransport: document.getElementById("in-transport"),
    inOther: document.getElementById("in-other"),
    outHousehold: document.getElementById("out-household"),
    outScholarship: document.getElementById("out-scholarship"),
    outRakuten: document.getElementById("out-rakuten"),
    outPaypay: document.getElementById("out-paypay"),
    outSpot: document.getElementById("out-spot"),
    balSmbc: document.getElementById("bal-smbc"),
    balResona: document.getElementById("bal-resona"),
    balRakuten: document.getElementById("bal-rakuten"),
    inputMemo: document.getElementById("input-memo"),

    // リアルタイム計算表示
    liveIncome: document.getElementById("live-income"),
    liveExpense: document.getElementById("live-expense"),
    liveBalance: document.getElementById("live-balance"),
    liveAssets: document.getElementById("live-assets"),

    // バックアップ関連
    backupStorageDesc: document.getElementById("backup-storage-desc"),
    btnExportJson: document.getElementById("btn-export-json"),
    btnImportTrigger: document.getElementById("btn-import-trigger"),
    inputImportJson: document.getElementById("input-import-json"),
    btnRestoreSample: document.getElementById("btn-restore-sample"),

    // AI分析・明細・利用ログ
    aiTargetMonth: document.getElementById("ai-target-month"),
    aiCardType: document.getElementById("ai-card-type"),
    aiImageInput: document.getElementById("ai-image-input"),
    btnAiSelectImages: document.getElementById("btn-ai-select-images"),
    btnAiClearImages: document.getElementById("btn-ai-clear-images"),
    aiImagePreview: document.getElementById("ai-image-preview"),
    btnRunAiAnalysis: document.getElementById("btn-run-ai-analysis"),
    aiStatusMsg: document.getElementById("ai-status-msg"),
    aiReportMonthLabel: document.getElementById("ai-report-month-label"),
    btnApplyCardTotals: document.getElementById("btn-apply-card-totals"),
    aiRakutenTotal: document.getElementById("ai-rakuten-total"),
    aiPaypayTotal: document.getElementById("ai-paypay-total"),
    aiAnalysisSummary: document.getElementById("ai-analysis-summary"),
    aiNextGoal: document.getElementById("ai-next-goal"),
    btnSaveAiReport: document.getElementById("btn-save-ai-report"),
    aiRakutenItemsCount: document.getElementById("ai-rakuten-items-count"),
    aiRakutenItemsTbody: document.getElementById("ai-rakuten-items-tbody"),
    aiPaypayItemsCount: document.getElementById("ai-paypay-items-count"),
    aiPaypayItemsTbody: document.getElementById("ai-paypay-items-tbody"),
    aiLogCount: document.getElementById("ai-log-count"),
    aiLogTokens: document.getElementById("ai-log-tokens"),
    aiLogUsd: document.getElementById("ai-log-usd"),
    aiUsageLogsTbody: document.getElementById("ai-usage-logs-tbody"),

    // トースト
    toast: document.getElementById("toast"),
  };

  /**
   * 数値を通貨フォーマット（¥123,456）に整形
   */
  function formatYen(value, withSign = false) {
    const num = Number(value) || 0;
    const absStr = Math.abs(num).toLocaleString("ja-JP");
    if (num < 0) return `-¥${absStr}`;
    if (withSign && num > 0) return `+¥${absStr}`;
    return `¥${absStr}`;
  }

  /**
   * 数値入力を安全な非負整数として取得
   */
  function toNonNegativeInt(val) {
    const n = parseInt(val, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  /**
   * 数値入力を符号付き整数（キャンセル等のマイナス対応）として取得
   */
  function toSignedInt(val) {
    const n = parseInt(val, 10);
    return Number.isFinite(n) ? n : 0;
  }

  /**
   * 今日の日付（YYYY-MM-DD）を取得
   */
  function getTodayString() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  /**
   * 簡易UUID生成（ローカルモード時のID用）
   */
  function generateId() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return `local-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  /**
   * 月次レコードの集計値を計算して返す
   */
  function calcRecordTotals(rec) {
    const totalIncome =
      (rec.income?.salary || 0) +
      (rec.income?.transport || 0) +
      (rec.income?.other || 0);
    const totalExpense =
      (rec.expense?.household || 0) +
      (rec.expense?.scholarship || 0) +
      (rec.expense?.rakutenCard || 0) +
      (rec.expense?.paypayCard || 0) +
      (rec.expense?.spot || 0);
    const balance = totalIncome - totalExpense;
    const totalAssets =
      (rec.balances?.smbc || 0) +
      (rec.balances?.resona || 0) +
      (rec.balances?.rakuten || 0);
    return { totalIncome, totalExpense, balance, totalAssets };
  }

  /**
   * トースト通知を表示
   */
  let toastTimer = null;
  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.remove("show");
    }, 3000);
  }

  /**
   * Supabase DB行 <-> アプリ内月次オブジェクトの変換
   */
  function dbRowToMonthly(row) {
    return {
      month: row.month,
      income: {
        salary: row.salary ?? 0,
        transport: row.transport ?? 0,
        other: row.other_income ?? 0,
      },
      expense: {
        household: row.household ?? 0,
        scholarship: row.scholarship ?? 0,
        rakutenCard: row.rakuten_card ?? 0,
        paypayCard: row.paypay_card ?? 0,
        spot: row.spot_expense ?? 0,
      },
      balances: {
        smbc: row.smbc_balance ?? 0,
        resona: row.resona_balance ?? 0,
        rakuten: row.rakuten_balance ?? 0,
      },
      memo: row.memo || "",
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  }

  function monthlyToDbRow(rec) {
    return {
      user_id: currentUser.id,
      month: rec.month,
      salary: rec.income.salary,
      transport: rec.income.transport,
      other_income: rec.income.other,
      household: rec.expense.household,
      scholarship: rec.expense.scholarship,
      rakuten_card: rec.expense.rakutenCard,
      paypay_card: rec.expense.paypayCard,
      spot_expense: rec.expense.spot,
      smbc_balance: rec.balances.smbc,
      resona_balance: rec.balances.resona,
      rakuten_balance: rec.balances.rakuten,
      memo: rec.memo,
      updated_at: rec.updatedAt || new Date().toISOString(),
    };
  }

  function dbRowToDaily(row) {
    return {
      id: row.id,
      date: row.date,
      cashAmount: row.cash_amount ?? 0,
      isWasteful: Boolean(row.is_wasteful),
      memo: row.memo || "",
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  }

  /**
   * データの並び替え
   */
  function sortAllRecords() {
    records.sort((a, b) => a.month.localeCompare(b.month));
    dailyRecords.sort((a, b) => b.date.localeCompare(a.date));
  }

  /**
   * localStorage からの読み込み・保存
   */
  function loadLocalData() {
    const initialized = localStorage.getItem(INIT_FLAG_KEY);
    const rawMonthly = localStorage.getItem(STORAGE_KEY);
    const rawDaily = localStorage.getItem(DAILY_STORAGE_KEY);

    if (!initialized && !rawMonthly) {
      records = JSON.parse(JSON.stringify(SAMPLE_RECORDS));
      dailyRecords = [];
      saveLocalData();
      return;
    }

    try {
      const parsedM = JSON.parse(rawMonthly || "[]");
      records = Array.isArray(parsedM) ? parsedM : [];
    } catch {
      records = [];
    }

    try {
      const parsedD = JSON.parse(rawDaily || "[]");
      dailyRecords = Array.isArray(parsedD) ? parsedD : [];
    } catch {
      dailyRecords = [];
    }

    try {
      const parsedAi = JSON.parse(localStorage.getItem(AI_REPORTS_STORAGE_KEY) || "[]");
      aiReports = Array.isArray(parsedAi) ? parsedAi : [];
    } catch {
      aiReports = [];
    }
    sortAllRecords();
  }

  function saveLocalData() {
    sortAllRecords();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(dailyRecords));
    localStorage.setItem(AI_REPORTS_STORAGE_KEY, JSON.stringify(aiReports));
    localStorage.setItem(INIT_FLAG_KEY, "1");
  }

  /**
   * Supabase からのデータ読み込み
   */
  async function loadCloudData() {
    const [mRes, dRes, aiRes, logRes] = await Promise.all([
      supabaseClient.from("monthly_records").select("*").order("month", { ascending: true }),
      supabaseClient.from("daily_records").select("*").order("date", { ascending: false }),
      supabaseClient.from("ai_reports").select("*").order("month", { ascending: false }),
      supabaseClient.from("ai_usage_logs").select("*").order("created_at", { ascending: false }).limit(50),
    ]);

    if (mRes.error) {
      throw new Error(`月次データの取得に失敗: ${mRes.error.message}`);
    }
    if (dRes.error) {
      throw new Error(`日次データの取得に失敗: ${dRes.error.message}`);
    }

    records = (mRes.data || []).map(dbRowToMonthly);
    dailyRecords = (dRes.data || []).map(dbRowToDaily);
    aiReports = aiRes.error ? [] : (aiRes.data || []);
    aiUsageLogs = logRes.error ? [] : (logRes.data || []);
    sortAllRecords();
  }

  /**
   * タブ切り替え処理
   */
  function switchTab(tabName) {
    el.tabBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    el.tabContents.forEach((sec) => {
      sec.classList.toggle("active", sec.id === `tab-${tabName}`);
    });
  }

  /**
   * フォームのリアルタイム計算を更新（月次）
   */
  function updateLiveSummary() {
    const income =
      toNonNegativeInt(el.inSalary.value) +
      toNonNegativeInt(el.inTransport.value) +
      toNonNegativeInt(el.inOther.value);
    const expense =
      toNonNegativeInt(el.outHousehold.value) +
      toNonNegativeInt(el.outScholarship.value) +
      toNonNegativeInt(el.outRakuten.value) +
      toNonNegativeInt(el.outPaypay.value) +
      toNonNegativeInt(el.outSpot.value);
    const balance = income - expense;
    const assets =
      toNonNegativeInt(el.balSmbc.value) +
      toNonNegativeInt(el.balResona.value) +
      toNonNegativeInt(el.balRakuten.value);

    el.liveIncome.textContent = formatYen(income);
    el.liveExpense.textContent = formatYen(expense);
    el.liveBalance.textContent = formatYen(balance, true);
    el.liveBalance.className = balance >= 0 ? "surplus" : "deficit";
    el.liveAssets.textContent = formatYen(assets);
  }

  /**
   * 月次フォームのリセット
   */
  function resetForm() {
    el.form.reset();
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    el.inputMonth.value = ym;
    el.outHousehold.value = 100000;
    el.inSalary.value = 0;
    el.inTransport.value = 0;
    el.inOther.value = 0;
    el.outScholarship.value = 0;
    el.outRakuten.value = 0;
    el.outPaypay.value = 0;
    el.outSpot.value = 0;
    el.balSmbc.value = 0;
    el.balResona.value = 0;
    el.balRakuten.value = 0;
    el.inputMemo.value = "";
    el.formTitle.textContent = "月次確定データ入力";
    updateLiveSummary();
  }

  /**
   * 日次フォームのリセット
   */
  function resetDailyForm() {
    el.dailyForm.reset();
    el.dailyEditId.value = "";
    el.dailyDate.value = getTodayString();
    el.dailyCash.value = 0;
    el.dailyMemo.value = "";
    const noWasteRadio = document.querySelector('input[name="daily-waste"][value="false"]');
    if (noWasteRadio) noWasteRadio.checked = true;
    el.dailyFormTitle.textContent = "今日の記録を追加";
  }

  /**
   * 月次データの編集読み込み
   */
  function editRecord(month) {
    const rec = records.find((r) => r.month === month);
    if (!rec) return;

    el.inputMonth.value = rec.month;
    el.inSalary.value = rec.income?.salary ?? 0;
    el.inTransport.value = rec.income?.transport ?? 0;
    el.inOther.value = rec.income?.other ?? 0;
    el.outHousehold.value = rec.expense?.household ?? 0;
    el.outScholarship.value = rec.expense?.scholarship ?? 0;
    el.outRakuten.value = rec.expense?.rakutenCard ?? 0;
    el.outPaypay.value = rec.expense?.paypayCard ?? 0;
    el.outSpot.value = rec.expense?.spot ?? 0;
    el.balSmbc.value = rec.balances?.smbc ?? 0;
    el.balResona.value = rec.balances?.resona ?? 0;
    el.balRakuten.value = rec.balances?.rakuten ?? 0;
    el.inputMemo.value = rec.memo || "";

    el.formTitle.textContent = `月次データの編集（${rec.month}）`;
    updateLiveSummary();
    switchTab("entry");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /**
   * 月次データの削除
   */
  async function deleteRecord(month) {
    if (!confirm(`${month} のデータを削除してもよろしいですか？`)) {
      return;
    }

    if (isCloudMode) {
      const { error } = await supabaseClient
        .from("monthly_records")
        .delete()
        .eq("month", month);
      if (error) {
        alert(`削除に失敗しました: ${error.message}`);
        return;
      }
    }

    records = records.filter((r) => r.month !== month);
    if (!isCloudMode) saveLocalData();
    renderAll();
    showToast(`${month} のデータを削除しました`);
  }

  /**
   * 日次データの編集読み込み
   */
  function editDailyRecord(id) {
    const rec = dailyRecords.find((r) => r.id === id);
    if (!rec) return;

    el.dailyEditId.value = rec.id;
    el.dailyDate.value = rec.date;
    el.dailyCash.value = rec.cashAmount;
    el.dailyMemo.value = rec.memo || "";
    const radio = document.querySelector(
      `input[name="daily-waste"][value="${rec.isWasteful ? "true" : "false"}"]`
    );
    if (radio) radio.checked = true;

    el.dailyFormTitle.textContent = `日次記録の編集（${rec.date}）`;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /**
   * 日次データの削除
   */
  async function deleteDailyRecord(id) {
    const rec = dailyRecords.find((r) => r.id === id);
    if (!rec) return;
    if (!confirm(`${rec.date}（${formatYen(rec.cashAmount)}）の記録を削除しますか？`)) {
      return;
    }

    if (isCloudMode) {
      const { error } = await supabaseClient.from("daily_records").delete().eq("id", id);
      if (error) {
        alert(`削除に失敗しました: ${error.message}`);
        return;
      }
    }

    dailyRecords = dailyRecords.filter((r) => r.id !== id);
    if (!isCloudMode) saveLocalData();
    renderDailySection();
    showToast("日次記録を削除しました");
  }

  /**
   * 年選択プルダウンを更新
   */
  function updateYearSelector() {
    const yearsSet = new Set(records.map((r) => r.month.slice(0, 4)));
    if (yearsSet.size === 0) {
      yearsSet.add(String(new Date().getFullYear()));
    }
    const years = Array.from(yearsSet).sort((a, b) => b.localeCompare(a));
    const prevValue = el.analysisYear.value;

    el.analysisYear.innerHTML = "";
    years.forEach((y) => {
      const opt = document.createElement("option");
      opt.value = y;
      opt.textContent = `${y}年`;
      el.analysisYear.appendChild(opt);
    });

    if (years.includes(prevValue)) {
      el.analysisYear.value = prevValue;
    } else {
      el.analysisYear.value = years[0];
    }
  }

  /**
   * ダッシュボード（KPI・年次比較表・グラフ）を描画
   */
  function renderDashboard() {
    updateYearSelector();
    const selectedYear = el.analysisYear.value;
    el.chartYearLabel.textContent = selectedYear;

    const yearRecords = records.filter((r) => r.month.startsWith(`${selectedYear}-`));
    let sumIncome = 0;
    let sumExpense = 0;
    yearRecords.forEach((r) => {
      const t = calcRecordTotals(r);
      sumIncome += t.totalIncome;
      sumExpense += t.totalExpense;
    });
    const sumBalance = sumIncome - sumExpense;
    const count = yearRecords.length;
    const avgIncome = count > 0 ? Math.round(sumIncome / count) : 0;
    const avgExpense = count > 0 ? Math.round(sumExpense / count) : 0;
    const savingsRate = sumIncome > 0 ? ((sumBalance / sumIncome) * 100).toFixed(1) : "0.0";

    el.kpiAnnualIncome.textContent = formatYen(sumIncome);
    el.kpiIncomeAvg.textContent = `月平均 ${formatYen(avgIncome)}（${count}ヶ月分）`;
    el.kpiAnnualExpense.textContent = formatYen(sumExpense);
    el.kpiExpenseAvg.textContent = `月平均 ${formatYen(avgExpense)}（基準 ${formatYen(BASELINE_EXPENSE)}）`;

    el.kpiAnnualBalance.textContent = formatYen(sumBalance, true);
    el.kpiAnnualBalance.className = `kpi-value ${sumBalance >= 0 ? "surplus" : "deficit"}`;
    el.kpiSavingsRate.textContent = `貯蓄率 ${savingsRate}%`;

    if (records.length > 0) {
      const latest = records[records.length - 1];
      const latestTotals = calcRecordTotals(latest);
      el.kpiLatestAssets.textContent = formatYen(latestTotals.totalAssets);
      el.kpiLatestMonth.textContent = `対象月: ${latest.month}（三井住友 ${formatYen(latest.balances.smbc)} / りそな ${formatYen(latest.balances.resona)} / 楽天 ${formatYen(latest.balances.rakuten)}）`;
    } else {
      el.kpiLatestAssets.textContent = "¥0";
      el.kpiLatestMonth.textContent = "対象月: データなし";
    }

    renderYearlyComparisonTable();
    renderCharts(selectedYear);
  }

  /**
   * 全期間 年次比較表を描画
   */
  function renderYearlyComparisonTable() {
    el.yearlyTbody.innerHTML = "";
    if (records.length === 0) {
      el.yearlyTbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;">データがありません</td></tr>`;
      return;
    }

    const byYear = {};
    records.forEach((rec) => {
      const y = rec.month.slice(0, 4);
      if (!byYear[y]) byYear[y] = [];
      byYear[y].push(rec);
    });

    const years = Object.keys(byYear).sort((a, b) => b.localeCompare(a));
    years.forEach((y) => {
      const list = byYear[y];
      let totalIn = 0;
      let totalOut = 0;
      list.forEach((r) => {
        const t = calcRecordTotals(r);
        totalIn += t.totalIncome;
        totalOut += t.totalExpense;
      });
      const net = totalIn - totalOut;
      const rate = totalIn > 0 ? ((net / totalIn) * 100).toFixed(1) : "0.0";
      const lastRec = list[list.length - 1];
      const lastAssets = calcRecordTotals(lastRec).totalAssets;

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${y}年</strong></td>
        <td>${list.length}ヶ月</td>
        <td class="num income">${formatYen(totalIn)}</td>
        <td class="num expense">${formatYen(totalOut)}</td>
        <td class="num ${net >= 0 ? "surplus" : "deficit"}"><strong>${formatYen(net, true)}</strong></td>
        <td class="num">${rate}%</td>
        <td class="num total-asset"><strong>${formatYen(lastAssets)}</strong></td>
      `;
      el.yearlyTbody.appendChild(tr);
    });
  }

  /**
   * Chart.js グラフを描画
   */
  function renderCharts(selectedYear) {
    const monthlyFallback = document.getElementById("monthlyChartFallback");
    const assetsFallback = document.getElementById("assetsChartFallback");

    if (typeof Chart === "undefined") {
      monthlyFallback.hidden = false;
      assetsFallback.hidden = false;
      return;
    }
    monthlyFallback.hidden = true;
    assetsFallback.hidden = true;

    const monthLabels = Array.from({ length: 12 }, (_, i) => `${i + 1}月`);
    const incomeSeries = new Array(12).fill(0);
    const expenseSeries = new Array(12).fill(0);
    const balanceSeries = new Array(12).fill(0);

    records
      .filter((r) => r.month.startsWith(`${selectedYear}-`))
      .forEach((r) => {
        const mIdx = parseInt(r.month.slice(5, 7), 10) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          const t = calcRecordTotals(r);
          incomeSeries[mIdx] = t.totalIncome;
          expenseSeries[mIdx] = t.totalExpense;
          balanceSeries[mIdx] = t.balance;
        }
      });

    const ctxMonthly = document.getElementById("monthlyChart").getContext("2d");
    if (monthlyChartInstance) monthlyChartInstance.destroy();
    monthlyChartInstance = new Chart(ctxMonthly, {
      data: {
        labels: monthLabels,
        datasets: [
          {
            type: "bar",
            label: "確定収入",
            data: incomeSeries,
            backgroundColor: "rgba(5, 150, 105, 0.72)",
            borderRadius: 4,
          },
          {
            type: "bar",
            label: "確定支出",
            data: expenseSeries,
            backgroundColor: "rgba(220, 38, 38, 0.72)",
            borderRadius: 4,
          },
          {
            type: "line",
            label: "確定黒字（赤字）",
            data: balanceSeries,
            borderColor: "#2563eb",
            backgroundColor: "#2563eb",
            borderWidth: 2,
            tension: 0.2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          y: {
            ticks: {
              callback: (v) => `¥${Number(v).toLocaleString("ja-JP")}`,
            },
          },
        },
      },
    });

    const assetLabels = records.map((r) => r.month);
    const smbcSeries = records.map((r) => r.balances?.smbc || 0);
    const resonaSeries = records.map((r) => r.balances?.resona || 0);
    const rakutenSeries = records.map((r) => r.balances?.rakuten || 0);
    const totalAssetSeries = records.map((r) => calcRecordTotals(r).totalAssets);

    const ctxAssets = document.getElementById("assetsChart").getContext("2d");
    if (assetsChartInstance) assetsChartInstance.destroy();
    assetsChartInstance = new Chart(ctxAssets, {
      data: {
        labels: assetLabels,
        datasets: [
          {
            type: "bar",
            label: "三井住友銀行",
            data: smbcSeries,
            backgroundColor: "rgba(16, 185, 129, 0.75)",
            stack: "accounts",
          },
          {
            type: "bar",
            label: "りそな銀行",
            data: resonaSeries,
            backgroundColor: "rgba(59, 130, 246, 0.75)",
            stack: "accounts",
          },
          {
            type: "bar",
            label: "楽天銀行",
            data: rakutenSeries,
            backgroundColor: "rgba(245, 158, 11, 0.75)",
            stack: "accounts",
          },
          {
            type: "line",
            label: "総資産合計",
            data: totalAssetSeries,
            borderColor: "#7c3aed",
            backgroundColor: "#7c3aed",
            borderWidth: 2.5,
            tension: 0.2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          x: { stacked: true },
          y: {
            stacked: true,
            ticks: {
              callback: (v) => `¥${Number(v).toLocaleString("ja-JP")}`,
            },
          },
        },
      },
    });
  }

  /**
   * 毎日の記録セクションを描画
   */
  function renderDailySection() {
    const filterMonth = el.dailyFilterMonth.value || getTodayString().slice(0, 7);
    const filtered = dailyRecords.filter((r) => r.date.startsWith(filterMonth));

    let sumCash = 0;
    let wasteCount = 0;
    filtered.forEach((r) => {
      sumCash += r.cashAmount || 0;
      if (r.isWasteful) wasteCount += 1;
    });

    const totalCount = filtered.length;
    const cleanCount = totalCount - wasteCount;
    const cleanRate = totalCount > 0 ? ((cleanCount / totalCount) * 100).toFixed(1) : "100.0";
    const diffBudget = HOUSEHOLD_BUDGET - sumCash;

    el.dailyKpiCash.textContent = formatYen(sumCash);
    el.dailyKpiCashSub.textContent =
      diffBudget >= 0
        ? `家計10万の残り目安: ${formatYen(diffBudget)}`
        : `家計10万を超過: ${formatYen(Math.abs(diffBudget))}`;

    el.dailyKpiCount.textContent = `${totalCount}件`;
    el.dailyKpiWasteCount.textContent = `無駄遣いあり: ${wasteCount}回`;
    el.dailyKpiCleanRate.textContent = `${cleanRate}%`;

    el.dailyRecordCount.textContent = `${filtered.length}件`;
    el.dailyListTbody.innerHTML = "";

    if (filtered.length === 0) {
      el.dailyListTbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#64748b;">${filterMonth} の記録はまだありません</td></tr>`;
      return;
    }

    filtered.forEach((rec) => {
      const tr = document.createElement("tr");

      const dateTd = document.createElement("td");
      dateTd.innerHTML = `<strong>${rec.date}</strong>`;

      const cashTd = document.createElement("td");
      cashTd.className = "num expense";
      cashTd.textContent = formatYen(rec.cashAmount);

      const wasteTd = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = `badge-waste ${rec.isWasteful ? "ng" : "ok"}`;
      badge.textContent = rec.isWasteful ? "あり" : "なし";
      wasteTd.appendChild(badge);

      const memoTd = document.createElement("td");
      memoTd.className = "memo-cell";
      memoTd.textContent = rec.memo || "-";

      const actionTd = document.createElement("td");
      const btnWrap = document.createElement("div");
      btnWrap.className = "action-btns";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-sm btn-outline";
      editBtn.textContent = "編集";
      editBtn.addEventListener("click", () => editDailyRecord(rec.id));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger-outline";
      delBtn.textContent = "削除";
      delBtn.addEventListener("click", () => deleteDailyRecord(rec.id));

      btnWrap.appendChild(editBtn);
      btnWrap.appendChild(delBtn);
      actionTd.appendChild(btnWrap);

      tr.appendChild(dateTd);
      tr.appendChild(cashTd);
      tr.appendChild(wasteTd);
      tr.appendChild(memoTd);
      tr.appendChild(actionTd);
      el.dailyListTbody.appendChild(tr);
    });
  }

  /**
   * 月次データ一覧テーブルを描画
   */
  function renderMonthlyList() {
    el.recordCount.textContent = `${records.length}件`;
    el.monthlyListTbody.innerHTML = "";

    if (records.length === 0) {
      el.monthlyListTbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;">登録されたデータがありません</td></tr>`;
      return;
    }

    const descRecords = [...records].reverse();
    descRecords.forEach((rec) => {
      const t = calcRecordTotals(rec);
      const tr = document.createElement("tr");

      const memoTd = document.createElement("td");
      memoTd.className = "memo-cell";
      memoTd.textContent = rec.memo || "-";

      tr.innerHTML = `
        <td><strong>${rec.month}</strong></td>
        <td class="num income">${formatYen(t.totalIncome)}</td>
        <td class="num expense">${formatYen(t.totalExpense)}</td>
        <td class="num ${t.balance >= 0 ? "surplus" : "deficit"}"><strong>${formatYen(t.balance, true)}</strong></td>
        <td class="num total-asset"><strong>${formatYen(t.totalAssets)}</strong></td>
      `;
      tr.appendChild(memoTd);

      const actionTd = document.createElement("td");
      const btnWrap = document.createElement("div");
      btnWrap.className = "action-btns";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-sm btn-outline";
      editBtn.textContent = "編集";
      editBtn.addEventListener("click", () => editRecord(rec.month));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-danger-outline";
      delBtn.textContent = "削除";
      delBtn.addEventListener("click", () => deleteRecord(rec.month));

      btnWrap.appendChild(editBtn);
      btnWrap.appendChild(delBtn);
      actionTd.appendChild(btnWrap);
      tr.appendChild(actionTd);

      el.monthlyListTbody.appendChild(tr);
    });
  }

  /**
   * AI分析・カード明細・利用ログセクションを描画
   */
  function renderAiSection() {
    const targetMonth = el.aiTargetMonth.value || getTodayString().slice(0, 7);
    el.aiReportMonthLabel.textContent = targetMonth;

    const report = aiReports.find((r) => r.month === targetMonth);
    const rakutenTotal = report?.rakuten_total || 0;
    const paypayTotal = report?.paypay_total || 0;
    const items = Array.isArray(report?.card_items) ? report.card_items : [];

    el.aiRakutenTotal.textContent = formatYen(rakutenTotal);
    el.aiPaypayTotal.textContent = formatYen(paypayTotal);
    el.aiAnalysisSummary.value = report?.analysis_summary || "";
    el.aiNextGoal.value = report?.next_month_goal || "";
    el.btnApplyCardTotals.hidden = rakutenTotal === 0 && paypayTotal === 0;

    const rakutenItems = items.filter((it) => (it.card || "").includes("楽天"));
    const paypayItems = items.filter((it) => (it.card || "").toLowerCase().includes("paypay"));

    const renderCardItemsTable = (tbodyEl, countEl, list, cardName) => {
      countEl.textContent = `${list.length}件`;
      tbodyEl.innerHTML = "";
      if (list.length === 0) {
        tbodyEl.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#64748b;">${targetMonth} の${cardName}明細はまだありません</td></tr>`;
        return;
      }
      list.forEach((item) => {
        const tr = document.createElement("tr");
        [item.date || "-", item.merchant || "-", item.category || "-"].forEach((txt) => {
          const td = document.createElement("td");
          td.textContent = txt;
          tr.appendChild(td);
        });
        const amtTd = document.createElement("td");
        const amtVal = toSignedInt(item.amount);
        amtTd.className = `num ${amtVal < 0 ? "income" : "expense"}`;
        amtTd.textContent = formatYen(amtVal);
        tr.appendChild(amtTd);
        tbodyEl.appendChild(tr);
      });
    };

    renderCardItemsTable(el.aiRakutenItemsTbody, el.aiRakutenItemsCount, rakutenItems, "楽天カード");
    renderCardItemsTable(el.aiPaypayItemsTbody, el.aiPaypayItemsCount, paypayItems, "PayPayカード");

    // 今月のAPI利用ログ集計
    const currentYm = getTodayString().slice(0, 7);
    const monthLogs = aiUsageLogs.filter((l) => (l.created_at || "").startsWith(currentYm));
    let sumTokens = 0;
    let sumUsd = 0;
    monthLogs.forEach((l) => {
      sumTokens += Number(l.total_tokens) || 0;
      sumUsd += Number(l.estimated_usd) || 0;
    });

    el.aiLogCount.textContent = `${monthLogs.length}回`;
    el.aiLogTokens.textContent = sumTokens.toLocaleString("ja-JP");
    el.aiLogUsd.textContent = `$${sumUsd.toFixed(4)}`;

    el.aiUsageLogsTbody.innerHTML = "";
    if (aiUsageLogs.length === 0) {
      el.aiUsageLogsTbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;">まだAI実行ログはありません</td></tr>`;
    } else {
      aiUsageLogs.slice(0, 20).forEach((log) => {
        const tr = document.createElement("tr");
        const dt = log.created_at ? new Date(log.created_at).toLocaleString("ja-JP") : "-";
        tr.innerHTML = `
          <td>${dt}</td>
          <td>${log.month || "-"}</td>
          <td>${log.model || "-"}</td>
          <td class="num">${(log.prompt_tokens || 0).toLocaleString("ja-JP")}</td>
          <td class="num">${(log.output_tokens || 0).toLocaleString("ja-JP")}</td>
          <td class="num">$${Number(log.estimated_usd || 0).toFixed(5)}</td>
        `;
        el.aiUsageLogsTbody.appendChild(tr);
      });
    }
  }

  /**
   * 画像をリサイズ・圧縮して軽量なJPEG Base64に変換する
   */
  function compressImageFile(file, maxSide = 960, quality = 0.7) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("画像のデコードに失敗しました"));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxSide || height > maxSide) {
            if (width >= height) {
              height = Math.round((height * maxSide) / width);
              width = maxSide;
            } else {
              width = Math.round((width * maxSide) / height);
              height = maxSide;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);

          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          const commaIdx = dataUrl.indexOf(",");
          const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
          resolve({ mimeType: "image/jpeg", base64, dataUrl });
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  /**
   * 画像選択時のプレビュー＆自動圧縮・Base64変換
   */
  async function handleAiImageSelect(e) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    selectedAiImages = [];
    el.aiImagePreview.innerHTML = "";

    for (const file of files) {
      try {
        const compressed = await compressImageFile(file);
        selectedAiImages.push(compressed);

        const img = document.createElement("img");
        img.src = compressed.dataUrl;
        img.className = "ai-preview-thumb";
        img.alt = file.name;
        el.aiImagePreview.appendChild(img);
        el.btnAiClearImages.hidden = false;
      } catch (err) {
        alert(`${file.name} の読み込みに失敗しました: ${err.message}`);
      }
    }
  }

  function clearAiImages() {
    selectedAiImages = [];
    el.aiImageInput.value = "";
    el.aiImagePreview.innerHTML = "";
    el.btnAiClearImages.hidden = true;
  }

  /**
   * Supabase Edge Function を呼び出してGemini分析を実行
   */
  async function handleRunAiAnalysis() {
    if (!isCloudMode || !supabaseClient) {
      alert("AI分析機能は Supabase ログイン時に利用できます。");
      return;
    }

    const month = el.aiTargetMonth.value || getTodayString().slice(0, 7);
    const monthlyRecord = records.find((r) => r.month === month) || null;
    const monthDaily = dailyRecords.filter((d) => d.date.startsWith(month));
    const dailySummary = {
      count: monthDaily.length,
      cashTotal: monthDaily.reduce((s, d) => s + (d.cashAmount || 0), 0),
      wasteCount: monthDaily.filter((d) => d.isWasteful).length,
      items: monthDaily.slice(0, 31).map((d) => ({
        date: d.date,
        cash: d.cashAmount,
        waste: d.isWasteful,
        memo: d.memo,
      })),
    };

    el.btnRunAiAnalysis.disabled = true;
    el.aiStatusMsg.textContent = "Gemini AI が明細と家計データを解析中である...少々待つのだ！";

    try {
      const cardHint = el.aiCardType.value || "auto";
      let totalUsedTokens = 0;

      if (selectedAiImages.length <= 1) {
        const { data, error } = await supabaseClient.functions.invoke("analyze-kakeibo", {
          body: {
            month,
            cardHint,
            append: false,
            images: selectedAiImages.map((i) => ({ mimeType: i.mimeType, base64: i.base64 })),
            monthlyRecord,
            dailySummary,
          },
        });
        if (error) {
          let detailMsg = error.message || "Edge Function の呼び出しに失敗しました";
          if (error.context && typeof error.context.json === "function") {
            try {
              const errBody = await error.context.json();
              if (errBody?.error) detailMsg = errBody.error;
            } catch {}
          }
          throw new Error(detailMsg);
        }
        if (data?.error) throw new Error(data.error);
        totalUsedTokens += data.usage?.total_tokens || 0;
      } else {
        // 複数枚の場合は546メモリ上限を防ぐため1枚ずつ順番に送信して合算する
        for (let i = 0; i < selectedAiImages.length; i++) {
          el.aiStatusMsg.textContent = `Gemini AI が解析中である（${i + 1} / ${selectedAiImages.length} 枚目）...`;
          const img = selectedAiImages[i];
          const { data, error } = await supabaseClient.functions.invoke("analyze-kakeibo", {
            body: {
              month,
              cardHint,
              append: i > 0,
              images: [{ mimeType: img.mimeType, base64: img.base64 }],
              monthlyRecord,
              dailySummary,
            },
          });
          if (error) {
            let detailMsg = error.message || "Edge Function の呼び出しに失敗しました";
            if (error.context && typeof error.context.json === "function") {
              try {
                const errBody = await error.context.json();
                if (errBody?.error) detailMsg = errBody.error;
              } catch {}
            }
            throw new Error(`${i + 1}枚目でエラー: ${detailMsg}`);
          }
          if (data?.error) throw new Error(`${i + 1}枚目でエラー: ${data.error}`);
          totalUsedTokens += data.usage?.total_tokens || 0;
        }
      }

      // 複数枚スクショ時の重複行の排除と、楽天/PayPay合計の正確な再計算
      const { data: latestRep } = await supabaseClient
        .from("ai_reports")
        .select("*")
        .eq("user_id", currentUser.id)
        .eq("month", month)
        .maybeSingle();

      if (latestRep && Array.isArray(latestRep.card_items) && latestRep.card_items.length > 0) {
        const seen = new Set();
        const deduped = [];
        for (const it of latestRep.card_items) {
          const cardName = it.card || "";
          const amt = toSignedInt(it.amount);
          const key = `${cardName}|${it.date || ""}|${it.merchant || ""}|${amt}`;
          if (!seen.has(key)) {
            seen.add(key);
            deduped.push({ ...it, amount: amt });
          }
        }
        const rakutenSum = deduped
          .filter((it) => (it.card || "").includes("楽天"))
          .reduce((s, it) => s + toSignedInt(it.amount), 0);
        const paypaySum = deduped
          .filter((it) => (it.card || "").toLowerCase().includes("paypay"))
          .reduce((s, it) => s + toSignedInt(it.amount), 0);

        await supabaseClient
          .from("ai_reports")
          .update({
            card_items: deduped,
            rakuten_total: rakutenSum !== 0 ? rakutenSum : latestRep.rakuten_total,
            paypay_total: paypaySum !== 0 ? paypaySum : latestRep.paypay_total,
            updated_at: new Date().toISOString(),
          })
          .eq("id", latestRep.id);
      }

      await loadCloudData();
      renderAiSection();
      clearAiImages();
      el.aiStatusMsg.textContent = `解析完了！（合計 ${totalUsedTokens.toLocaleString("ja-JP")} トークン使用）`;
      showToast(`${month} のAI分析を保存しました`);
    } catch (err) {
      el.aiStatusMsg.textContent = `エラー: ${err.message}`;
      alert(`AI分析に失敗しました: ${err.message}`);
    } finally {
      el.btnRunAiAnalysis.disabled = false;
    }
  }

  /**
   * AI分析・来月の目標を手動保存
   */
  async function handleSaveAiReport() {
    const month = el.aiTargetMonth.value || getTodayString().slice(0, 7);
    const existing = aiReports.find((r) => r.month === month);
    const reportObj = {
      month,
      rakuten_total: existing?.rakuten_total || 0,
      paypay_total: existing?.paypay_total || 0,
      card_items: existing?.card_items || [],
      analysis_summary: el.aiAnalysisSummary.value.trim(),
      next_month_goal: el.aiNextGoal.value.trim(),
      updated_at: new Date().toISOString(),
    };

    if (isCloudMode) {
      const { error } = await supabaseClient
        .from("ai_reports")
        .upsert({ user_id: currentUser.id, ...reportObj }, { onConflict: "user_id,month" });
      if (error) {
        alert(`保存に失敗しました: ${error.message}`);
        return;
      }
      await loadCloudData();
    } else {
      const idx = aiReports.findIndex((r) => r.month === month);
      if (idx >= 0) aiReports[idx] = reportObj;
      else aiReports.push(reportObj);
      saveLocalData();
    }

    renderAiSection();
    showToast(`${month} の分析・目標を保存しました`);
  }

  /**
   * 読み取ったカード合計を月次入力タブへ反映
   */
  function handleApplyCardTotals() {
    const month = el.aiTargetMonth.value || getTodayString().slice(0, 7);
    const report = aiReports.find((r) => r.month === month);
    if (!report) return;

    const existing = records.find((r) => r.month === month);
    if (existing) {
      editRecord(month);
    } else {
      resetForm();
      el.inputMonth.value = month;
    }
    if (report.rakuten_total > 0) el.outRakuten.value = report.rakuten_total;
    if (report.paypay_total > 0) el.outPaypay.value = report.paypay_total;
    updateLiveSummary();
    switchTab("entry");
    showToast(`${month} のカード合計を月次入力へ反映しました`);
  }

  /**
   * 画面全体を再描画
   */
  function renderAll() {
    renderDashboard();
    renderDailySection();
    renderMonthlyList();
    renderAiSection();
  }

  /**
   * 月次フォーム送信（新規登録・上書き更新）
   */
  async function handleFormSubmit(e) {
    e.preventDefault();
    const month = el.inputMonth.value;
    if (!/^\d{4}-\d{2}$/.test(month)) {
      alert("対象年月を正しく入力してください（例: 2026-11）。");
      return;
    }

    const newRecord = {
      month,
      income: {
        salary: toNonNegativeInt(el.inSalary.value),
        transport: toNonNegativeInt(el.inTransport.value),
        other: toNonNegativeInt(el.inOther.value),
      },
      expense: {
        household: toNonNegativeInt(el.outHousehold.value),
        scholarship: toNonNegativeInt(el.outScholarship.value),
        rakutenCard: toNonNegativeInt(el.outRakuten.value),
        paypayCard: toNonNegativeInt(el.outPaypay.value),
        spot: toNonNegativeInt(el.outSpot.value),
      },
      balances: {
        smbc: toNonNegativeInt(el.balSmbc.value),
        resona: toNonNegativeInt(el.balResona.value),
        rakuten: toNonNegativeInt(el.balRakuten.value),
      },
      memo: el.inputMemo.value.trim(),
      updatedAt: new Date().toISOString(),
    };

    if (isCloudMode) {
      const { error } = await supabaseClient
        .from("monthly_records")
        .upsert(monthlyToDbRow(newRecord), { onConflict: "user_id,month" });
      if (error) {
        alert(`保存に失敗しました: ${error.message}`);
        return;
      }
    }

    const existingIdx = records.findIndex((r) => r.month === month);
    if (existingIdx >= 0) {
      records[existingIdx] = newRecord;
      showToast(`${month} のデータを更新しました`);
    } else {
      records.push(newRecord);
      showToast(`${month} のデータを新規保存しました`);
    }

    if (!isCloudMode) saveLocalData();
    renderAll();
    el.formTitle.textContent = `月次データの編集（${month}）`;
  }

  /**
   * 毎日の記録フォーム送信
   */
  async function handleDailySubmit(e) {
    e.preventDefault();
    const date = el.dailyDate.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      alert("日付を正しく入力してください。");
      return;
    }

    const editId = el.dailyEditId.value;
    const cashAmount = toNonNegativeInt(el.dailyCash.value);
    const wasteRadio = document.querySelector('input[name="daily-waste"]:checked');
    const isWasteful = wasteRadio ? wasteRadio.value === "true" : false;
    const memo = el.dailyMemo.value.trim();
    const updatedAt = new Date().toISOString();

    if (isCloudMode) {
      if (editId) {
        const { data, error } = await supabaseClient
          .from("daily_records")
          .update({ date, cash_amount: cashAmount, is_wasteful: isWasteful, memo, updated_at: updatedAt })
          .eq("id", editId)
          .select()
          .single();
        if (error) {
          alert(`更新に失敗しました: ${error.message}`);
          return;
        }
        const idx = dailyRecords.findIndex((r) => r.id === editId);
        if (idx >= 0) dailyRecords[idx] = dbRowToDaily(data);
        showToast(`${date} の記録を更新しました`);
      } else {
        const { data, error } = await supabaseClient
          .from("daily_records")
          .insert({
            user_id: currentUser.id,
            date,
            cash_amount: cashAmount,
            is_wasteful: isWasteful,
            memo,
            updated_at: updatedAt,
          })
          .select()
          .single();
        if (error) {
          alert(`保存に失敗しました: ${error.message}`);
          return;
        }
        dailyRecords.unshift(dbRowToDaily(data));
        showToast(`${date} の記録を保存しました`);
      }
    } else {
      if (editId) {
        const idx = dailyRecords.findIndex((r) => r.id === editId);
        if (idx >= 0) {
          dailyRecords[idx] = { id: editId, date, cashAmount, isWasteful, memo, updatedAt };
        }
        showToast(`${date} の記録を更新しました`);
      } else {
        dailyRecords.unshift({
          id: generateId(),
          date,
          cashAmount,
          isWasteful,
          memo,
          updatedAt,
        });
        showToast(`${date} の記録を保存しました`);
      }
      saveLocalData();
    }

    sortAllRecords();
    el.dailyFilterMonth.value = date.slice(0, 7);
    resetDailyForm();
    renderDailySection();
  }

  /**
   * JSONエクスポート（月次＋日次）
   */
  function handleExportJson() {
    const payload = {
      app: "kakeibo-app",
      version: 2,
      exportedAt: new Date().toISOString(),
      records,
      dailyRecords,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const today = getTodayString().replace(/-/g, "");
    a.href = url;
    a.download = `kakeibo-backup-${today}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("JSONバックアップをダウンロードしました");
  }

  /**
   * JSONインポート（v1・v2両対応）
   */
  function handleImportJson(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const importedMonthly = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.records)
          ? parsed.records
          : null;

        if (!importedMonthly) {
          throw new Error("不正なJSON形式です");
        }

        const validMonthly = importedMonthly.every(
          (r) => r && typeof r.month === "string" && /^\d{4}-\d{2}$/.test(r.month)
        );
        if (!validMonthly) {
          throw new Error("年月フォーマット（YYYY-MM）が含まれていません");
        }

        const importedDaily = Array.isArray(parsed.dailyRecords) ? parsed.dailyRecords : [];

        if (
          !confirm(
            `月次 ${importedMonthly.length}件・日次 ${importedDaily.length}件のデータを復元します。現在のデータは上書きされますがよろしいですか？`
          )
        ) {
          return;
        }

        if (isCloudMode) {
          // 既存データを置き換える
          await supabaseClient.from("monthly_records").delete().eq("user_id", currentUser.id);
          await supabaseClient.from("daily_records").delete().eq("user_id", currentUser.id);

          if (importedMonthly.length > 0) {
            const { error: mErr } = await supabaseClient
              .from("monthly_records")
              .insert(importedMonthly.map(monthlyToDbRow));
            if (mErr) throw new Error(mErr.message);
          }

          if (importedDaily.length > 0) {
            const rows = importedDaily.map((d) => ({
              user_id: currentUser.id,
              date: d.date,
              cash_amount: toNonNegativeInt(d.cashAmount),
              is_wasteful: Boolean(d.isWasteful),
              memo: d.memo || "",
              updated_at: d.updatedAt || new Date().toISOString(),
            }));
            const { error: dErr } = await supabaseClient.from("daily_records").insert(rows);
            if (dErr) throw new Error(dErr.message);
          }
          await loadCloudData();
        } else {
          records = importedMonthly;
          dailyRecords = importedDaily.map((d) => ({
            id: d.id || generateId(),
            date: d.date,
            cashAmount: toNonNegativeInt(d.cashAmount),
            isWasteful: Boolean(d.isWasteful),
            memo: d.memo || "",
            updatedAt: d.updatedAt || new Date().toISOString(),
          }));
          saveLocalData();
        }

        renderAll();
        showToast(`データを復元しました`);
      } catch (err) {
        alert(`復元に失敗しました: ${err.message}`);
      } finally {
        el.inputImportJson.value = "";
      }
    };
    reader.readAsText(file);
  }

  /**
   * サンプルデータへリセット
   */
  async function handleRestoreSample() {
    if (
      !confirm(
        "現在の月次・日次データを消去し、初期サンプルデータ（2026-11）のみの状態に戻しますか？"
      )
    ) {
      return;
    }
    const sampleCopy = JSON.parse(JSON.stringify(SAMPLE_RECORDS));

    if (isCloudMode) {
      await supabaseClient.from("monthly_records").delete().eq("user_id", currentUser.id);
      await supabaseClient.from("daily_records").delete().eq("user_id", currentUser.id);
      const { error } = await supabaseClient
        .from("monthly_records")
        .insert(sampleCopy.map(monthlyToDbRow));
      if (error) {
        alert(`リセットに失敗しました: ${error.message}`);
        return;
      }
      await loadCloudData();
    } else {
      records = sampleCopy;
      dailyRecords = [];
      saveLocalData();
    }

    renderAll();
    resetForm();
    resetDailyForm();
    showToast("サンプルデータにリセットしました");
  }

  /**
   * 認証状態のUI反映
   */
  function updateStorageBadge() {
    if (isCloudMode) {
      el.storageModeBadge.textContent = "☁️ クラウドDB同期中";
      el.storageModeBadge.classList.add("cloud");
      el.backupStorageDesc.textContent =
        "現在 Supabase（クラウドDB）と自動同期中です。万が一に備えてJSONファイルでのバックアップ保存・復元も可能です。";
    } else {
      el.storageModeBadge.textContent = "🔒 ローカル保存のみ";
      el.storageModeBadge.classList.remove("cloud");
      el.backupStorageDesc.textContent =
        "入力したデータはすべてブラウザ内（localStorage）にのみ保存され、外部サーバーへ送信されません。定期的にJSONファイルでバックアップを保存してください。";
    }
  }

  /**
   * ログイン処理（Supabaseモード時）
   */
  async function handleLogin(e) {
    e.preventDefault();
    el.authError.hidden = true;
    const email = el.authEmail.value.trim();
    const password = el.authPassword.value;

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      el.authError.textContent = `ログインに失敗しました: ${error.message}`;
      el.authError.hidden = false;
      return;
    }

    currentUser = data.user;
    await enterAuthenticatedApp();
    showToast("ログインしました");
  }

  /**
   * ログアウト処理
   */
  async function handleLogout() {
    if (!supabaseClient) return;
    await supabaseClient.auth.signOut();
    currentUser = null;
    records = [];
    dailyRecords = [];
    el.appShell.hidden = true;
    el.btnLogout.hidden = true;
    el.authGate.hidden = false;
    el.authPassword.value = "";
    showToast("ログアウトしました");
  }

  /**
   * ログイン後のアプリ表示
   */
  async function enterAuthenticatedApp() {
    el.authGate.hidden = true;
    el.appShell.hidden = false;
    el.btnLogout.hidden = false;
    try {
      await loadCloudData();
    } catch (err) {
      alert(err.message);
    }
    resetForm();
    resetDailyForm();
    renderAll();
  }

  /**
   * イベントリスナー登録と初期化
   */
  async function init() {
    const cfg = window.KAKEIBO_CONFIG || {};
    const hasSupabaseConfig =
      Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) &&
      typeof window.supabase !== "undefined";

    isCloudMode = hasSupabaseConfig;
    updateStorageBadge();

    // 表示月の初期値（今月）
    const currentYm = getTodayString().slice(0, 7);
    el.dailyFilterMonth.value = currentYm;
    el.aiTargetMonth.value = currentYm;

    // タブ切り替え
    el.tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // 年選択・日次月選択・AI対象月変更
    el.analysisYear.addEventListener("change", renderDashboard);
    el.dailyFilterMonth.addEventListener("change", renderDailySection);
    el.aiTargetMonth.addEventListener("change", renderAiSection);

    // AI分析・画像イベント
    el.btnAiSelectImages.addEventListener("click", () => el.aiImageInput.click());
    el.aiImageInput.addEventListener("change", handleAiImageSelect);
    el.btnAiClearImages.addEventListener("click", clearAiImages);
    el.btnRunAiAnalysis.addEventListener("click", handleRunAiAnalysis);
    el.btnSaveAiReport.addEventListener("click", handleSaveAiReport);
    el.btnApplyCardTotals.addEventListener("click", handleApplyCardTotals);

    // フォーム入力値変更時のリアルタイム自動計算
    const liveInputs = [
      el.inSalary,
      el.inTransport,
      el.inOther,
      el.outHousehold,
      el.outScholarship,
      el.outRakuten,
      el.outPaypay,
      el.outSpot,
      el.balSmbc,
      el.balResona,
      el.balRakuten,
    ];
    liveInputs.forEach((input) => {
      input.addEventListener("input", updateLiveSummary);
    });

    el.form.addEventListener("submit", handleFormSubmit);
    el.btnResetForm.addEventListener("click", resetForm);

    el.dailyForm.addEventListener("submit", handleDailySubmit);
    el.btnDailyReset.addEventListener("click", resetDailyForm);

    // バックアップ・復元
    el.btnExportJson.addEventListener("click", handleExportJson);
    el.btnImportTrigger.addEventListener("click", () => el.inputImportJson.click());
    el.inputImportJson.addEventListener("change", handleImportJson);
    el.btnRestoreSample.addEventListener("click", handleRestoreSample);

    // 認証イベント
    el.authForm.addEventListener("submit", handleLogin);
    el.btnLogout.addEventListener("click", handleLogout);

    if (isCloudMode) {
      supabaseClient = window.supabase.createClient(
        cfg.SUPABASE_URL,
        cfg.SUPABASE_ANON_KEY
      );
      const { data } = await supabaseClient.auth.getSession();
      if (data?.session?.user) {
        currentUser = data.session.user;
        await enterAuthenticatedApp();
      } else {
        el.appShell.hidden = true;
        el.authGate.hidden = false;
      }
    } else {
      el.authGate.hidden = true;
      el.appShell.hidden = false;
      loadLocalData();
      resetForm();
      resetDailyForm();
      renderAll();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
