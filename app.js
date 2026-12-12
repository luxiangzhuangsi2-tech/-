/**
 * 長期家計分析・資産推移Webアプリ メインスクリプト（リファクタリング・軽量化版）
 * - 機能: 年次・月次分析、予算診断、円グラフ、NISA管理、毎日記録、AI明細読取、年払い予定
 */

(() => {
  "use strict";

  const STORAGE_KEYS = {
    monthly: "kakeibo_monthly_records_v1",
    daily: "kakeibo_daily_records_v1",
    aiReports: "kakeibo_ai_reports_v1",
    currentMonthGoals: "kakeibo_ai_current_goals_v1",
    events: "kakeibo_special_events_v1",
    fixedMasters: "kakeibo_fixed_cost_masters_v1",
    spotMemos: "kakeibo_spot_memos_v1",
    nisaBalances: "kakeibo_nisa_balances_v1",
    wealthV6: "kakeibo_wealth_v6_v1",
    wasteAmounts: "kakeibo_waste_amounts_v1",
    customPrompt: "kakeibo_ai_custom_prompt_v1",
    initFlag: "kakeibo_initialized_v1",
  };

  const AI_PROMPT_PRESETS = {
    strict: "画像内の「請求予定額」「利用合計」と各明細の合計が一致するか厳密に照合し、ポイント充当や返金のマイナス明細も漏らさず抽出してください。",
    sub: "カード明細の中から毎月の固定費・サブスクリプション（通信費・動画・音楽・クラウド等）を特定し、見直し候補を分析コメントに挙げてください。",
    coach: "今月の無駄遣い合計額・回数とカード明細を厳しくチェックし、来月確実に削れる項目を3つ具体的に指摘してください。",
    olive: "三井住友カード（Olive）やdカード・JCBなど楽天・PayPay以外のカード明細も、カード名・店名・金額を正確に抽出してください。",
  };

  // 家計管理の基準値
  const BUDGET = {
    incomeTarget: 170000,
    fixedBase: 129865,
    cardLimit: 42000,
    totalBase: 171865,
    householdCash: 100000,
  };

  const SAMPLE_RECORDS = [
    {
      month: "2026-11",
      income: { salary: 200000, transport: 6000, other: 0 },
      expense: { household: 100000, scholarship: 25000, rakutenCard: 30000, paypayCard: 12000, spot: 0, spotMemo: "" },
      balances: { smbc: 50000, resona: 100000, rakuten: 42000, nisaPrincipal: 0, nisaBalance: 0, stockBalance: 0, scholarshipDebt: 0 },
      memo: "サンプルデータ（後から実際の確定値に上書き可能）",
      updatedAt: new Date().toISOString(),
    },
  ];

  // アプリケーション状態
  let records = [];
  let dailyRecords = [];
  let aiReports = [];
  let aiUsageLogs = [];
  let specialEvents = [];
  let fixedCostMasters = [];
  let selectedAiImages = [];
  let aiChatMessages = [];
  let aiChatMonth = "";
  let editingCardItemIndex = -1;
  let pendingNewCardItem = null;
  const chartInstances = {};

  let supabaseClient = null;
  let currentUser = null;
  let isCloudMode = false;
  let dbMissingNisaColumns = false;
  let dbMissingWealthV6Columns = false;
  let dbMissingCurrentGoalColumn = false;

  const $ = (id) => document.getElementById(id);
  const el = {
    storageModeBadge: $("storage-mode-badge"),
    btnLogout: $("btn-logout"),
    authGate: $("auth-gate"),
    authForm: $("auth-form"),
    authEmail: $("auth-email"),
    authPassword: $("auth-password"),
    authError: $("auth-error"),
    appShell: $("app-shell"),
    tabBtns: document.querySelectorAll(".tab-btn"),
    tabContents: document.querySelectorAll(".tab-content"),

    // 年次分析・月次診断
    wealthPhaseBadge: $("wealth-phase-badge"),
    wealthRunwayMonths: $("wealth-runway-months"),
    wealthRunwaySub: $("wealth-runway-sub"),
    wealthEnoughPct: $("wealth-enough-pct"),
    wealthEnoughDiff: $("wealth-enough-diff"),
    wealthDefensePct: $("wealth-defense-pct"),
    wealthDefenseSub: $("wealth-defense-sub"),
    wealthBarLabel: $("wealth-bar-label"),
    wealthProgressBar: $("wealth-progress-bar"),
    wealthGrossAssets: $("wealth-gross-assets"),
    wealthScholarshipDebt: $("wealth-scholarship-debt"),
    wealthNetWorth: $("wealth-net-worth"),
    wealthBucketDefenseVal: $("wealth-bucket-defense-val"),
    wealthBucketDefenseBar: $("wealth-bucket-defense-bar"),
    wealthBucketTravelVal: $("wealth-bucket-travel-val"),
    wealthBucketTravelBar: $("wealth-bucket-travel-bar"),
    wealthCoreBar: $("wealth-core-bar"),
    wealthConvBar: $("wealth-conv-bar"),
    wealthInvestStatus: $("wealth-invest-status"),
    specialEventsAlert: $("special-events-alert"),
    specialEventsAlertText: $("special-events-alert-text"),
    btnGotoRulesEvents: $("btn-goto-rules-events"),
    cockpitMonthLabel: $("cockpit-month-label"),
    cockpitSalaryMode: $("cockpit-salary-mode"),
    cockpitGoalSource: $("cockpit-goal-source"),
    btnCockpitWeeklyReview: $("btn-cockpit-weekly-review"),
    cockpitGoalText: $("cockpit-goal-text"),
    cockpitRemainBox: $("cockpit-remain-box"),
    cockpitWeeklyGrid: $("cockpit-weekly-grid"),
    analysisYear: $("analysis-year"),
    analysisMonth: $("analysis-month"),
    chartYearLabel: $("chart-year-label"),
    kpiAnnualIncome: $("kpi-annual-income"),
    kpiIncomeAvg: $("kpi-income-avg"),
    kpiAnnualExpense: $("kpi-annual-expense"),
    kpiExpenseAvg: $("kpi-expense-avg"),
    kpiAnnualBalance: $("kpi-annual-balance"),
    kpiSavingsRate: $("kpi-savings-rate"),
    kpiLatestAssets: $("kpi-latest-assets"),
    kpiLatestMonth: $("kpi-latest-month"),
    kpiLatestNisa: $("kpi-latest-nisa"),
    budgetDiagnosisBox: $("budget-diagnosis-box"),
    dashboardDailyEventsBox: $("dashboard-daily-events-box"),
    categoryDrilldownBox: $("category-drilldown-box"),
    drilldownTitle: $("drilldown-title"),
    drilldownTbody: $("drilldown-tbody"),
    btnCloseDrilldown: $("btn-close-drilldown"),
    yearlyTbody: $("yearly-comparison-tbody"),

    // 毎日の記録
    dailyFilterMonth: $("daily-filter-month"),
    dailyFilterWasteOnly: $("daily-filter-waste-only"),
    dailyKpiCash: $("daily-kpi-cash"),
    dailyKpiCashSub: $("daily-kpi-cash-sub"),
    dailyKpiPace: $("daily-kpi-pace"),
    dailyKpiWasteAmount: $("daily-kpi-waste-amount"),
    dailyKpiWasteRatio: $("daily-kpi-waste-ratio"),
    dailyKpiCount: $("daily-kpi-count"),
    dailyKpiCleanRate: $("daily-kpi-clean-rate"),
    dailyFormTitle: $("daily-form-title"),
    dailyForm: $("daily-form"),
    dailyEditId: $("daily-edit-id"),
    dailyDate: $("daily-date"),
    dailyCash: $("daily-cash"),
    dailyWasteAmount: $("daily-waste-amount"),
    dailyWasteAmountGroup: $("daily-waste-amount-group"),
    dailyMemo: $("daily-memo"),
    btnDailyNomoney: $("btn-daily-nomoney"),
    btnDailyReset: $("btn-daily-reset"),
    dailyCalendarGrid: $("daily-calendar-grid"),
    dailyRecordCount: $("daily-record-count"),
    dailyListTbody: $("daily-list-tbody"),

    // 月次入力
    monthlyListTbody: $("monthly-list-tbody"),
    recordCount: $("record-count"),
    form: $("monthly-form"),
    formTitle: $("form-title"),
    btnCopyPrevMonth: $("btn-copy-prev-month"),
    btnCopyFixedMasters: $("btn-copy-fixed-masters"),
    btnResetForm: $("btn-reset-form"),
    inputMonth: $("input-month"),
    entryDailyHint: $("entry-daily-hint"),
    inSalary: $("in-salary"),
    inTransport: $("in-transport"),
    inOther: $("in-other"),
    outHousehold: $("out-household"),
    outScholarship: $("out-scholarship"),
    outRakuten: $("out-rakuten"),
    outPaypay: $("out-paypay"),
    outSpot: $("out-spot"),
    outSpotMemo: $("out-spot-memo"),
    balSmbc: $("bal-smbc"),
    balResona: $("bal-resona"),
    balRakuten: $("bal-rakuten"),
    balNisaPrincipal: $("bal-nisa-principal"),
    balNisa: $("bal-nisa"),
    balStock: $("bal-stock"),
    balScholarshipDebt: $("bal-scholarship-debt"),
    nisaSyncNotice: $("nisa-sync-notice"),
    wealthV6SyncNotice: $("wealth-v6-sync-notice"),
    inputMemo: $("input-memo"),
    liveIncome: $("live-income"),
    liveExpense: $("live-expense"),
    liveBalance: $("live-balance"),
    liveAssets: $("live-assets"),

    // AI分析・明細・ログ
    aiTargetMonth: $("ai-target-month"),
    aiCardType: $("ai-card-type"),
    aiCustomPrompt: $("ai-custom-prompt"),
    aiPromptPresets: $("ai-prompt-presets"),
    aiImageInput: $("ai-image-input"),
    btnAiSelectImages: $("btn-ai-select-images"),
    btnAiClearImages: $("btn-ai-clear-images"),
    aiImagePreview: $("ai-image-preview"),
    btnCopyAiPrompt: $("btn-copy-ai-prompt"),
    btnRunAiAnalysis: $("btn-run-ai-analysis"),
    aiStatusMsg: $("ai-status-msg"),
    aiChatCard: $("ai-chat-card"),
    aiChatModeDesc: $("ai-chat-mode-desc"),
    aiChatMessages: $("ai-chat-messages"),
    aiChatInput: $("ai-chat-input"),
    btnAiChatStart: $("btn-ai-chat-start"),
    btnAiChatSend: $("btn-ai-chat-send"),
    btnAiChatFinalize: $("btn-ai-chat-finalize"),
    btnAiChatReset: $("btn-ai-chat-reset"),
    aiChatStatus: $("ai-chat-status"),
    aiReportMonthLabel: $("ai-report-month-label"),
    btnApplyCardTotals: $("btn-apply-card-totals"),
    btnApplyCardTotalsNext: $("btn-apply-card-totals-next"),
    aiCardBreakdownHint: $("ai-card-breakdown-hint"),
    aiRakutenTotal: $("ai-rakuten-total"),
    aiPaypayTotal: $("ai-paypay-total"),
    aiCurrentGoal: $("ai-current-goal"),
    aiCurrentGoalSource: $("ai-current-goal-source"),
    aiCurrentGoalSyncNotice: $("ai-current-goal-sync-notice"),
    aiAnalysisSummary: $("ai-analysis-summary"),
    aiNextGoal: $("ai-next-goal"),
    btnSaveAiReport: $("btn-save-ai-report"),
    aiRakutenItemsCount: $("ai-rakuten-items-count"),
    aiRakutenItemsTbody: $("ai-rakuten-items-tbody"),
    aiPaypayItemsCount: $("ai-paypay-items-count"),
    aiPaypayItemsTbody: $("ai-paypay-items-tbody"),
    aiOtherCardBox: $("ai-other-card-box"),
    aiOtherItemsCount: $("ai-other-items-count"),
    aiOtherItemsTbody: $("ai-other-items-tbody"),
    btnAddRakutenItem: $("btn-add-rakuten-item"),
    btnAddPaypayItem: $("btn-add-paypay-item"),
    btnClearRakutenItems: $("btn-clear-rakuten-items"),
    btnClearPaypayItems: $("btn-clear-paypay-items"),
    aiLogCount: $("ai-log-count"),
    aiLogTokens: $("ai-log-tokens"),
    aiLogUsd: $("ai-log-usd"),
    aiUsageLogsTbody: $("ai-usage-logs-tbody"),

    // 固定費マスタ・年払い予定・バックアップ
    fixedMastersCount: $("fixed-masters-count"),
    btnResetFixedMasters: $("btn-reset-fixed-masters"),
    masterSumFixed: $("master-sum-fixed"),
    masterSumCard: $("master-sum-card"),
    masterSumMonthly: $("master-sum-monthly"),
    masterSumAnnual: $("master-sum-annual"),
    fixedMasterForm: $("fixed-master-form"),
    fixedMasterEditId: $("fixed-master-edit-id"),
    fixedMasterGroup: $("fixed-master-group"),
    fixedMasterName: $("fixed-master-name"),
    fixedMasterAmount: $("fixed-master-amount"),
    fixedMasterPayment: $("fixed-master-payment"),
    fixedMasterMemo: $("fixed-master-memo"),
    btnFixedMasterSave: $("btn-fixed-master-save"),
    btnFixedMasterCancel: $("btn-fixed-master-cancel"),
    fixedMastersTbody: $("fixed-masters-tbody"),
    specialEventForm: $("special-event-form"),
    eventMonth: $("event-month"),
    eventTitle: $("event-title"),
    eventAmount: $("event-amount"),
    specialEventsCount: $("special-events-count"),
    specialEventsTbody: $("special-events-tbody"),
    backupStorageDesc: $("backup-storage-desc"),
    btnExportJson: $("btn-export-json"),
    btnImportTrigger: $("btn-import-trigger"),
    inputImportJson: $("input-import-json"),
    btnRestoreSample: $("btn-restore-sample"),
    toast: $("toast"),
  };

  // ========================================================================
  // 共通ユーティリティ
  // ========================================================================
  const formatYen = (value, withSign = false) => {
    const num = Number(value) || 0;
    const absStr = Math.abs(num).toLocaleString("ja-JP");
    if (num < 0) return `-¥${absStr}`;
    if (withSign && num > 0) return `+¥${absStr}`;
    return `¥${absStr}`;
  };

  const toNonNegativeInt = (val) => {
    const n = parseInt(val, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };

  const toSignedInt = (val) => {
    const n = parseInt(val, 10);
    return Number.isFinite(n) ? n : 0;
  };

  const getTodayString = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const generateId = () =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `local-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  const appendCell = (tr, text, className = "") => {
    const td = document.createElement("td");
    if (className) td.className = className;
    td.textContent = text;
    tr.appendChild(td);
    return td;
  };

  let toastTimer = null;
  const showToast = (message) => {
    el.toast.textContent = message;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), 3000);
  };

  const calcRecordTotals = (rec) => {
    const totalIncome = (rec.income?.salary || 0) + (rec.income?.transport || 0) + (rec.income?.other || 0);
    const totalExpense =
      (rec.expense?.household || 0) +
      (rec.expense?.scholarship || 0) +
      (rec.expense?.rakutenCard || 0) +
      (rec.expense?.paypayCard || 0) +
      (rec.expense?.spot || 0);
    const bankAssets = (rec.balances?.smbc || 0) + (rec.balances?.resona || 0) + (rec.balances?.rakuten || 0);
    const nisaBalance = rec.balances?.nisaBalance || 0;
    const nisaPrincipal = rec.balances?.nisaPrincipal || 0;
    const stockBalance = rec.balances?.stockBalance || 0;
    const scholarshipDebt = rec.balances?.scholarshipDebt || 0;
    const totalAssets = bankAssets + nisaBalance + stockBalance;
    return {
      totalIncome,
      totalExpense,
      balance: totalIncome - totalExpense,
      bankAssets,
      nisaBalance,
      nisaPrincipal,
      nisaGain: nisaBalance - nisaPrincipal,
      stockBalance,
      scholarshipDebt,
      totalAssets,
      netWorth: totalAssets - scholarshipDebt,
    };
  };

  const mountChart = (key, canvasId, config) => {
    const canvas = $(canvasId);
    if (!canvas || typeof Chart === "undefined") return;
    if (chartInstances[key]) chartInstances[key].destroy();
    chartInstances[key] = new Chart(canvas.getContext("2d"), config);
  };

  const extractEdgeError = async (error, fallback = "通信エラーが発生しました") => {
    let msg = error?.message || fallback;
    if (error?.context && typeof error.context.json === "function") {
      try {
        const body = await error.context.json();
        if (body?.error) msg = body.error;
      } catch {}
    }
    return msg;
  };

  // ========================================================================
  // データ変換・読み書き（ローカル & Supabase）
  // ========================================================================
  const readLocalSpotMemos = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.spotMemos) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  };

  const writeLocalSpotMemo = (month, spotMemo) => {
    const map = readLocalSpotMemos();
    map[month] = spotMemo || "";
    localStorage.setItem(STORAGE_KEYS.spotMemos, JSON.stringify(map));
  };

  const readLocalNisaBalances = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.nisaBalances) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  };

  const writeLocalNisaBalance = (month, nisaPrincipal, nisaBalance, pendingSync = false) => {
    const map = readLocalNisaBalances();
    map[month] = {
      nisaPrincipal: toNonNegativeInt(nisaPrincipal),
      nisaBalance: toNonNegativeInt(nisaBalance),
      pendingSync: Boolean(pendingSync),
    };
    localStorage.setItem(STORAGE_KEYS.nisaBalances, JSON.stringify(map));
  };

  const updateNisaSyncNotice = () => {
    if (el.nisaSyncNotice) {
      el.nisaSyncNotice.hidden = !(isCloudMode && dbMissingNisaColumns);
    }
  };

  const readLocalWealthV6 = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.wealthV6) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  };

  const writeLocalWealthV6 = (month, stockBalance, scholarshipDebt, pendingSync = false) => {
    const map = readLocalWealthV6();
    map[month] = {
      stockBalance: toNonNegativeInt(stockBalance),
      scholarshipDebt: toNonNegativeInt(scholarshipDebt),
      pendingSync: Boolean(pendingSync),
    };
    localStorage.setItem(STORAGE_KEYS.wealthV6, JSON.stringify(map));
  };

  const updateWealthV6SyncNotice = () => {
    if (el.wealthV6SyncNotice) {
      el.wealthV6SyncNotice.hidden = !(isCloudMode && dbMissingWealthV6Columns);
    }
  };

  const getDefaultFixedMasters = () => JSON.parse(JSON.stringify(window.KakeiboLogic.DEFAULT_FIXED_COST_MASTERS));

  const dbRowToFixedMaster = (row) => ({
    id: row.id,
    categoryGroup: row.category_group || "基本生活費・固定費",
    name: row.name || "",
    budgetAmount: row.budget_amount ?? 0,
    cycle: row.cycle || "毎月",
    paymentMethod: row.payment_method || "",
    memo: row.memo || "",
    sortOrder: row.sort_order ?? 0,
  });

  const fixedMasterToDbRow = (m) => ({
    user_id: currentUser.id,
    category_group: m.categoryGroup || "基本生活費・固定費",
    name: m.name || "",
    budget_amount: toNonNegativeInt(m.budgetAmount),
    cycle: m.categoryGroup === "別枠（スポット年払い）" ? "年1回" : (m.cycle || "毎月"),
    payment_method: m.paymentMethod || "",
    memo: m.memo || "",
    sort_order: Number(m.sortOrder) || 0,
    updated_at: new Date().toISOString(),
  });

  const dbRowToMonthly = (row) => {
    const localSpotMemos = readLocalSpotMemos();
    const localNisaMap = readLocalNisaBalances();
    const localWealthMap = readLocalWealthV6();
    const nisaMerged = window.KakeiboLogic.mergeMonthlyNisaFromRow(row, localNisaMap[row.month]);
    const wealthMerged = window.KakeiboLogic.mergeMonthlyWealthFromRow(row, localWealthMap[row.month]);
    return {
      month: row.month,
      income: { salary: row.salary ?? 0, transport: row.transport ?? 0, other: row.other_income ?? 0 },
      expense: {
        household: row.household ?? 0,
        scholarship: row.scholarship ?? 0,
        rakutenCard: row.rakuten_card ?? 0,
        paypayCard: row.paypay_card ?? 0,
        spot: row.spot_expense ?? 0,
        spotMemo: row.spot_memo !== undefined ? (row.spot_memo || "") : (localSpotMemos[row.month] || ""),
      },
      balances: {
        smbc: row.smbc_balance ?? 0,
        resona: row.resona_balance ?? 0,
        rakuten: row.rakuten_balance ?? 0,
        nisaPrincipal: nisaMerged.nisaPrincipal,
        nisaBalance: nisaMerged.nisaBalance,
        stockBalance: wealthMerged.stockBalance,
        scholarshipDebt: wealthMerged.scholarshipDebt,
      },
      memo: row.memo || "",
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  };

  const monthlyToDbRow = (rec, includeNisa = true, includeSpotMemo = true, includeWealthV6 = true) => {
    const row = {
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
    if (includeNisa) {
      row.nisa_principal = rec.balances.nisaPrincipal || 0;
      row.nisa_balance = rec.balances.nisaBalance || 0;
    }
    if (includeSpotMemo) {
      row.spot_memo = rec.expense.spotMemo || "";
    }
    if (includeWealthV6) {
      row.stock_balance = rec.balances.stockBalance || 0;
      row.scholarship_debt = rec.balances.scholarshipDebt || 0;
    }
    return row;
  };

  const readLocalWasteMap = () => {
    try {
      const m = JSON.parse(localStorage.getItem(STORAGE_KEYS.wasteAmounts) || "{}");
      return m && typeof m === "object" ? m : {};
    } catch {
      return {};
    }
  };

  const writeLocalWasteAmount = (id, amount) => {
    if (!id) return;
    const map = readLocalWasteMap();
    const val = toNonNegativeInt(amount);
    if (val > 0) map[id] = val;
    else delete map[id];
    localStorage.setItem(STORAGE_KEYS.wasteAmounts, JSON.stringify(map));
  };

  const dbRowToDaily = (row) => {
    const localMap = readLocalWasteMap();
    const dbWaste = row.waste_amount;
    const wasteAmount = dbWaste !== undefined && dbWaste !== null ? toNonNegativeInt(dbWaste) : toNonNegativeInt(localMap[row.id]);
    return {
      id: row.id,
      date: row.date,
      cashAmount: row.cash_amount ?? 0,
      isWasteful: Boolean(row.is_wasteful) || wasteAmount > 0,
      wasteAmount,
      memo: row.memo || "",
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  };

  const sortAllRecords = () => {
    records.sort((a, b) => a.month.localeCompare(b.month));
    dailyRecords.sort((a, b) => b.date.localeCompare(a.date));
    specialEvents.sort((a, b) => a.target_month.localeCompare(b.target_month));
    fixedCostMasters.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  };

  const loadLocalData = () => {
    const readJson = (key, def = []) => {
      try {
        const v = JSON.parse(localStorage.getItem(key) || "null");
        return Array.isArray(v) ? v : def;
      } catch {
        return def;
      }
    };
    if (!localStorage.getItem(STORAGE_KEYS.initFlag) && !localStorage.getItem(STORAGE_KEYS.monthly)) {
      records = JSON.parse(JSON.stringify(SAMPLE_RECORDS));
      fixedCostMasters = getDefaultFixedMasters();
      saveLocalData();
      return;
    }
    records = readJson(STORAGE_KEYS.monthly);
    dailyRecords = readJson(STORAGE_KEYS.daily);
    aiReports = readJson(STORAGE_KEYS.aiReports);
    specialEvents = readJson(STORAGE_KEYS.events);
    const savedMasters = readJson(STORAGE_KEYS.fixedMasters, null);
    fixedCostMasters = savedMasters && savedMasters.length > 0 ? savedMasters : getDefaultFixedMasters();
    sortAllRecords();
  };

  const readLocalCurrentMonthGoals = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.currentMonthGoals) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  };

  const writeLocalCurrentMonthGoal = (month, goalText, pendingSync = false) => {
    const map = readLocalCurrentMonthGoals();
    const cleaned = String(goalText || "").trim();
    if (cleaned) {
      map[month] = { goal: cleaned, pendingSync: Boolean(pendingSync) };
    } else {
      delete map[month];
    }
    localStorage.setItem(STORAGE_KEYS.currentMonthGoals, JSON.stringify(map));
  };

  const updateCurrentGoalSyncNotice = () => {
    if (el.aiCurrentGoalSyncNotice) {
      el.aiCurrentGoalSyncNotice.hidden = !(isCloudMode && dbMissingCurrentGoalColumn);
    }
  };

  const upsertAiReportCloudSafe = async (reportObj) => {
    let includeCurrentGoal = true;
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const payload = { user_id: currentUser.id, ...reportObj };
      if (!includeCurrentGoal) delete payload.current_month_goal;
      const { error } = await supabaseClient
        .from("ai_reports")
        .upsert(payload, { onConflict: "user_id,month" });
      if (!error) {
        if (!includeCurrentGoal) {
          dbMissingCurrentGoalColumn = true;
          writeLocalCurrentMonthGoal(reportObj.month, reportObj.current_month_goal || "", true);
        } else {
          dbMissingCurrentGoalColumn = false;
          writeLocalCurrentMonthGoal(reportObj.month, reportObj.current_month_goal || "", false);
        }
        updateCurrentGoalSyncNotice();
        return { error: null, includeCurrentGoal };
      }
      lastError = error;
      const fb = window.KakeiboLogic.resolveAiReportUpsertFallback(error.message, { includeCurrentGoal });
      if (!fb.shouldRetry) break;
      includeCurrentGoal = fb.includeCurrentGoal;
    }
    return { error: lastError, includeCurrentGoal };
  };

  const saveLocalData = () => {
    sortAllRecords();
    localStorage.setItem(STORAGE_KEYS.monthly, JSON.stringify(records));
    localStorage.setItem(STORAGE_KEYS.daily, JSON.stringify(dailyRecords));
    localStorage.setItem(STORAGE_KEYS.aiReports, JSON.stringify(aiReports));
    localStorage.setItem(STORAGE_KEYS.events, JSON.stringify(specialEvents));
    localStorage.setItem(STORAGE_KEYS.fixedMasters, JSON.stringify(fixedCostMasters));
    localStorage.setItem(STORAGE_KEYS.initFlag, "1");
  };

  const loadCloudData = async () => {
    const [mRes, dRes, aiRes, logRes, evRes, fmRes] = await Promise.all([
      supabaseClient.from("monthly_records").select("*").order("month", { ascending: true }),
      supabaseClient.from("daily_records").select("*").order("date", { ascending: false }),
      supabaseClient.from("ai_reports").select("*").order("month", { ascending: false }),
      supabaseClient.from("ai_usage_logs").select("*").order("created_at", { ascending: false }).limit(50),
      supabaseClient.from("special_events").select("*").order("target_month", { ascending: true }),
      supabaseClient.from("fixed_cost_masters").select("*").order("sort_order", { ascending: true }),
    ]);

    if (mRes.error) throw new Error(`月次データの取得に失敗: ${mRes.error.message}`);
    if (dRes.error) throw new Error(`日次データの取得に失敗: ${dRes.error.message}`);

    const monthlyRows = mRes.data || [];
    const localNisaMap = readLocalNisaBalances();
    const localWealthMap = readLocalWealthV6();
    dbMissingNisaColumns =
      monthlyRows.length > 0 &&
      (!Object.prototype.hasOwnProperty.call(monthlyRows[0], "nisa_principal") ||
        !Object.prototype.hasOwnProperty.call(monthlyRows[0], "nisa_balance"));
    dbMissingWealthV6Columns =
      monthlyRows.length > 0 &&
      (!Object.prototype.hasOwnProperty.call(monthlyRows[0], "stock_balance") ||
        !Object.prototype.hasOwnProperty.call(monthlyRows[0], "scholarship_debt"));
    updateNisaSyncNotice();
    updateWealthV6SyncNotice();

    records = monthlyRows.map(dbRowToMonthly);

    if (!dbMissingNisaColumns && monthlyRows.length > 0) {
      for (const row of monthlyRows) {
        const merged = window.KakeiboLogic.mergeMonthlyNisaFromRow(row, localNisaMap[row.month]);
        if (merged.needsBackfill) {
          const { error: backfillErr } = await supabaseClient
            .from("monthly_records")
            .update({ nisa_principal: merged.nisaPrincipal, nisa_balance: merged.nisaBalance })
            .eq("user_id", currentUser.id)
            .eq("month", row.month);
          if (!backfillErr) {
            writeLocalNisaBalance(row.month, merged.nisaPrincipal, merged.nisaBalance, false);
          }
        }
      }
    }
    if (!dbMissingWealthV6Columns && monthlyRows.length > 0) {
      for (const row of monthlyRows) {
        const mergedW = window.KakeiboLogic.mergeMonthlyWealthFromRow(row, localWealthMap[row.month]);
        if (mergedW.needsBackfill) {
          const { error: backfillErr } = await supabaseClient
            .from("monthly_records")
            .update({ stock_balance: mergedW.stockBalance, scholarship_debt: mergedW.scholarshipDebt })
            .eq("user_id", currentUser.id)
            .eq("month", row.month);
          if (!backfillErr) {
            writeLocalWealthV6(row.month, mergedW.stockBalance, mergedW.scholarshipDebt, false);
          }
        }
      }
    }
    dailyRecords = (dRes.data || []).map(dbRowToDaily);
    const rawAiRows = aiRes.error ? [] : (aiRes.data || []);
    const localGoalMap = readLocalCurrentMonthGoals();
    dbMissingCurrentGoalColumn =
      rawAiRows.length > 0 && !Object.prototype.hasOwnProperty.call(rawAiRows[0], "current_month_goal");
    updateCurrentGoalSyncNotice();
    aiReports = rawAiRows.map((row) => {
      const hasCol = Object.prototype.hasOwnProperty.call(row, "current_month_goal");
      const dbGoal = hasCol ? String(row.current_month_goal || "") : "";
      const localEntry = localGoalMap[row.month];
      const mergedGoal = dbGoal || (!hasCol && localEntry?.goal ? String(localEntry.goal) : "");
      return { ...row, current_month_goal: mergedGoal };
    });
    if (!dbMissingCurrentGoalColumn && rawAiRows.length > 0) {
      for (const row of rawAiRows) {
        const localEntry = localGoalMap[row.month];
        if (!String(row.current_month_goal || "").trim() && localEntry?.pendingSync && localEntry?.goal) {
          const { error: bfErr } = await supabaseClient
            .from("ai_reports")
            .update({ current_month_goal: localEntry.goal })
            .eq("user_id", currentUser.id)
            .eq("month", row.month);
          if (!bfErr) {
            writeLocalCurrentMonthGoal(row.month, localEntry.goal, false);
            const target = aiReports.find((r) => r.month === row.month);
            if (target) target.current_month_goal = localEntry.goal;
          }
        }
      }
    }
    aiUsageLogs = logRes.error ? [] : (logRes.data || []);
    specialEvents = evRes.error ? JSON.parse(localStorage.getItem(STORAGE_KEYS.events) || "[]") : (evRes.data || []);

    if (fmRes.error) {
      const localMasters = JSON.parse(localStorage.getItem(STORAGE_KEYS.fixedMasters) || "[]");
      fixedCostMasters = Array.isArray(localMasters) && localMasters.length > 0 ? localMasters : getDefaultFixedMasters();
    } else if (!fmRes.data || fmRes.data.length === 0) {
      const presets = getDefaultFixedMasters();
      const { data: inserted, error: seedErr } = await supabaseClient
        .from("fixed_cost_masters")
        .insert(presets.map(fixedMasterToDbRow))
        .select();
      fixedCostMasters = !seedErr && Array.isArray(inserted) ? inserted.map(dbRowToFixedMaster) : presets;
    } else {
      fixedCostMasters = fmRes.data.map(dbRowToFixedMaster);
    }
    sortAllRecords();
  };

  const switchTab = (tabName) => {
    el.tabBtns.forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabName));
    el.tabContents.forEach((sec) => sec.classList.toggle("active", sec.id === `tab-${tabName}`));
  };

  // ========================================================================
  // ダッシュボード（年次分析・予算診断・円グラフ）
  // ========================================================================
  const updateSelectors = () => {
    const years = Array.from(new Set(records.map((r) => r.month.slice(0, 4))));
    if (years.length === 0) years.push(String(new Date().getFullYear()));
    years.sort((a, b) => b.localeCompare(a));

    const prevY = el.analysisYear.value;
    el.analysisYear.innerHTML = "";
    years.forEach((y) => {
      const opt = document.createElement("option");
      opt.value = y;
      opt.textContent = `${y}年`;
      el.analysisYear.appendChild(opt);
    });
    el.analysisYear.value = years.includes(prevY) ? prevY : years[0];

    const months = Array.from(new Set(records.map((r) => r.month))).sort((a, b) => b.localeCompare(a));
    if (months.length === 0) months.push(getTodayString().slice(0, 7));
    const prevM = el.analysisMonth.value;
    el.analysisMonth.innerHTML = "";
    months.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      el.analysisMonth.appendChild(opt);
    });
    el.analysisMonth.value = months.includes(prevM) ? prevM : months[0];
  };

  const renderBudgetAndDonuts = () => {
    const targetMonth = el.analysisMonth.value;
    const rec = records.find((r) => r.month === targetMonth);
    el.budgetDiagnosisBox.innerHTML = "";

    if (!rec) {
      el.budgetDiagnosisBox.innerHTML = `<p class="help-text">${targetMonth} の月次確定データがありません。</p>`;
    } else {
      const t = calcRecordTotals(rec);
      const fixedActual = (rec.expense?.household || 0) + (rec.expense?.scholarship || 0);
      const cardActual = (rec.expense?.rakutenCard || 0) + (rec.expense?.paypayCard || 0);
      const diagRep = aiReports.find((r) => r.month === targetMonth);
      const diagItems = Array.isArray(diagRep?.card_items) ? diagRep.card_items : [];
      const diagBd = window.KakeiboLogic.calcCardFixedVsVariable(diagItems, fixedCostMasters);
      const cardSubNote = diagItems.length > 0
        ? `（AI明細: 固定費 ${formatYen(diagBd.fixedTotal)} ／ 実質変動費 ${formatYen(diagBd.variableTotal)}）`
        : "";
      const items = [
        { label: "確定収入 vs 想定手取り", actual: t.totalIncome, target: BUDGET.incomeTarget, reverse: true },
        { label: "基本生活・固定費 vs 基準", actual: fixedActual, target: BUDGET.fixedBase, reverse: false },
        { label: "カード利用計 vs 通常枠", actual: cardActual, target: BUDGET.cardLimit, reverse: false, extraNote: cardSubNote },
        { label: "総支出 vs 基準合計", actual: t.totalExpense, target: BUDGET.totalBase, reverse: false },
      ];

      items.forEach(({ label, actual, target, reverse, extraNote = "" }) => {
        const diff = actual - target;
        const isGood = reverse ? diff >= 0 : diff <= 0;
        const pct = Math.min(100, Math.round((actual / Math.max(1, target)) * 100));
        const diffLabel = reverse
          ? diff >= 0 ? `目標比 +${formatYen(diff)}` : `目標比 ${formatYen(diff)}`
          : diff <= 0 ? `予算内（余裕 ${formatYen(Math.abs(diff))}）` : `予算超過（+${formatYen(diff)}）`;

        const div = document.createElement("div");
        div.className = "diag-item";
        div.innerHTML = `
          <div class="diag-head">
            <span>${label}</span>
            <span class="${isGood ? "income" : "expense"}">${formatYen(actual)}</span>
          </div>
          <div class="diag-bar-bg">
            <div class="diag-bar-fill ${isGood ? "ok" : "over"}" style="width:${pct}%"></div>
          </div>
          <div class="diag-sub">基準 ${formatYen(target)} ／ ${diffLabel}${extraNote ? `<br>${extraNote}` : ""}</div>
        `;
        el.budgetDiagnosisBox.appendChild(div);
      });
    }

    // 選択月の毎日記録サマリー＆直近特別支出予定をダッシュボードに表示
    const monthDaily = dailyRecords.filter((d) => d.date.startsWith(targetMonth));
    const dCash = monthDaily.reduce((s, d) => s + (d.cashAmount || 0), 0);
    const dWasteAmt = monthDaily.reduce((s, d) => s + (d.wasteAmount || 0), 0);
    const dWasteCnt = monthDaily.filter((d) => d.isWasteful || (d.wasteAmount || 0) > 0).length;
    const upcomingEvents = specialEvents.filter((ev) => ev.target_month >= targetMonth).slice(0, 3);
    const evText = upcomingEvents.length
      ? upcomingEvents.map((ev) => `${ev.target_month} ${ev.title} (${formatYen(ev.estimated_amount)})`).join(" / ")
      : "予定なし";
    el.dashboardDailyEventsBox.innerHTML = `
      <div class="context-pill">
        <strong>📅 ${targetMonth} の毎日記録</strong>
        現金利用 ${formatYen(dCash)}（${monthDaily.length}件）／ 無駄遣い <span class="expense">${formatYen(dWasteAmt)}</span>（${dWasteCnt}回）
      </div>
      <div class="context-pill">
        <strong>📌 直近の年払い・特別支出予定</strong>
        ${evText}
      </div>
    `;

    // 支出内訳ドーナツ
    const expData = rec
      ? [
          rec.expense?.household || 0,
          rec.expense?.scholarship || 0,
          rec.expense?.rakutenCard || 0,
          rec.expense?.paypayCard || 0,
          rec.expense?.spot || 0,
        ]
      : [0, 0, 0, 0, 0];

    mountChart("expensePie", "expensePieChart", {
      type: "doughnut",
      data: {
        labels: ["家計", "奨学金", "楽天カード", "PayPayカード", "スポット等"],
        datasets: [{
          data: expData,
          backgroundColor: ["#3b82f6", "#8b5cf6", "#ef4444", "#f59e0b", "#64748b"],
        }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } },
    });

    // カード明細カテゴリ別ドーナツ（クリックで該当カテゴリ明細を表示）
    el.categoryDrilldownBox.hidden = true;
    const rep = aiReports.find((r) => r.month === targetMonth);
    const allCardItems = Array.isArray(rep?.card_items) ? rep.card_items : [];
    const catMap = {};
    allCardItems.forEach((it) => {
      const amt = toSignedInt(it.amount);
      if (amt <= 0) return;
      const cat = it.category || "その他";
      catMap[cat] = (catMap[cat] || 0) + amt;
    });
    const catLabels = Object.keys(catMap);

    const showCategoryDrilldown = (category) => {
      if (!category || category === "明細なし") return;
      const matched = allCardItems.filter((it) => (it.category || "その他") === category);
      const sum = matched.reduce((s, it) => s + toSignedInt(it.amount), 0);
      el.drilldownTitle.textContent = `${category} の明細（${matched.length}件 / 計 ${formatYen(sum)}）`;
      el.drilldownTbody.innerHTML = "";
      matched.forEach((it) => {
        const tr = document.createElement("tr");
        appendCell(tr, it.date || "-");
        appendCell(tr, it.card || "-");
        appendCell(tr, it.merchant || "-");
        const amt = toSignedInt(it.amount);
        appendCell(tr, formatYen(amt), `num ${amt < 0 ? "income" : "expense"}`);
        el.drilldownTbody.appendChild(tr);
      });
      el.categoryDrilldownBox.hidden = false;
    };

    mountChart("cardCatPie", "cardCategoryPieChart", {
      type: "doughnut",
      data: {
        labels: catLabels.length ? catLabels : ["明細なし"],
        datasets: [{
          data: catLabels.length ? catLabels.map((k) => catMap[k]) : [1],
          backgroundColor: catLabels.length
            ? ["#10b981", "#3b82f6", "#f59e0b", "#ec4899", "#8b5cf6", "#64748b", "#14b8a6"]
            : ["#e2e8f0"],
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elements) => {
          if (elements && elements.length > 0 && catLabels.length > 0) {
            showCategoryDrilldown(catLabels[elements[0].index]);
          }
        },
        plugins: {
          legend: {
            position: "bottom",
            onClick: (_evt, legendItem) => {
              if (catLabels.length > 0 && legendItem.index !== undefined) {
                showCategoryDrilldown(catLabels[legendItem.index]);
              }
            },
          },
        },
      },
    });
  };

  const renderCurrentMonthCockpit = () => {
    if (!el.cockpitMonthLabel) return;
    const currentYm = getTodayString().slice(0, 7);
    el.cockpitMonthLabel.textContent = currentYm;

    // 当月の「今月の目標（週次見直し）」を最優先し、未設定なら先月の「来月の目標」を引き継ぐ（当月の来月目標は混ぜない）
    const currReport = aiReports.find((r) => r.month === currentYm);
    const goalInfo = window.KakeiboLogic.resolveCurrentMonthGoal(aiReports, currentYm);
    el.cockpitGoalText.textContent =
      goalInfo.goal || "まだ今月の目標が設定されていません（「週次で見直す」またはAI分析タブから設定できます）";
    if (el.cockpitGoalSource) {
      el.cockpitGoalSource.className = "goal-source-badge";
      if (goalInfo.source === "current_month") {
        el.cockpitGoalSource.textContent = "週次見直し済";
        el.cockpitGoalSource.classList.add("weekly");
      } else if (goalInfo.source === "prev_month_next_goal") {
        el.cockpitGoalSource.textContent = `${goalInfo.sourceMonth}から引継`;
        el.cockpitGoalSource.classList.add("inherited");
      } else {
        el.cockpitGoalSource.textContent = "";
      }
    }

    // 今月の給料確定前（基準予算モード）か確定後（実収入モード）かを判定
    const currRec = records.find((r) => r.month === currentYm);
    const hasConfirmedSalary = Boolean(currRec && (currRec.income?.salary || 0) > 0);
    el.cockpitSalaryMode.textContent = hasConfirmedSalary ? "✅ 確定収入モード（給与入力済）" : "⏳ 基準予算モード（給与未入力）";
    el.cockpitSalaryMode.classList.toggle("confirmed", hasConfirmedSalary);

    const weekly = window.KakeiboLogic.summarizeWeeklyDaily(dailyRecords, currentYm);

    // 今月のカード利用（AI読取があれば変動費、無ければ月次入力のカード計）
    const cardItems = Array.isArray(currReport?.card_items) ? currReport.card_items : [];
    const breakdown = window.KakeiboLogic.calcCardFixedVsVariable(cardItems, fixedCostMasters);
    const weeklyCard = window.KakeiboLogic.summarizeWeeklyCard(cardItems, fixedCostMasters, currentYm);
    const monthlyCardTotal = currRec ? (currRec.expense?.rakutenCard || 0) + (currRec.expense?.paypayCard || 0) : 0;
    const usedCardVar = cardItems.length > 0 ? breakdown.variableTotal : monthlyCardTotal;
    const cardRemain = BUDGET.cardLimit - usedCardVar;

    // 家計10万円は月初出金で管轄外のため、自分の管轄である「カード通常枠」と「手元現金・無駄遣い実績」を表示
    const remainCards = [
      {
        label: "カード通常枠 残り目安",
        value: formatYen(cardRemain),
        cls: cardRemain >= 0 ? "income" : "expense",
        sub: cardItems.length > 0
          ? `枠 ${formatYen(BUDGET.cardLimit)} − 変動費 ${formatYen(usedCardVar)}`
          : `枠 ${formatYen(BUDGET.cardLimit)} − 入力 ${formatYen(usedCardVar)}`,
      },
      {
        label: "今月の手元現金・無駄遣い計",
        value: formatYen(weekly.totalCash),
        cls: "expense",
        sub: `うち無駄遣い ${formatYen(weekly.totalWaste)}（${weekly.totalCount}件記録）`,
      },
    ];

    if (hasConfirmedSalary) {
      const t = calcRecordTotals(currRec);
      const fixedOut = (currRec.expense?.household || 0) + (currRec.expense?.scholarship || 0) + (cardItems.length > 0 ? breakdown.fixedTotal : 0);
      const netSpare = t.totalIncome - (fixedOut + usedCardVar);
      remainCards.push({
        label: "確定手取りベース余力",
        value: formatYen(netSpare, true),
        cls: netSpare >= 0 ? "surplus" : "deficit",
        sub: `確定収入 ${formatYen(t.totalIncome)} − 固定/変動計`,
      });
    }

    el.cockpitRemainBox.innerHTML = remainCards
      .map(
        (c) => `
      <div class="cockpit-remain-item">
        <span>${c.label}</span>
        <strong class="${c.cls}">${c.value}</strong>
        <small>${c.sub}</small>
      </div>
    `
      )
      .join("");

    el.cockpitWeeklyGrid.innerHTML = weekly.weeks
      .map((w, idx) => {
        const cw = weeklyCard.weeks[idx] || { variableTotal: 0, fixedTotal: 0, count: 0 };
        const fixedNote = cw.fixedTotal !== 0 ? ` <small>(固定${formatYen(cw.fixedTotal)})</small>` : "";
        return `
      <div class="week-pill">
        <strong>${w.label}</strong>
        <div>クレカ変動: ${formatYen(cw.variableTotal)}${fixedNote}</div>
        <div>手元現金: ${formatYen(w.cashTotal)}（${w.count}件）</div>
        <div class="${w.wasteTotal > 0 ? "expense" : ""}">無駄遣い: ${formatYen(w.wasteTotal)}</div>
      </div>
    `;
      })
      .join("") +
      (weeklyCard.undatedVariable !== 0 || weeklyCard.undatedFixed !== 0
        ? `<div class="week-pill"><strong>日付不明・別月明細</strong><div>クレカ変動: ${formatYen(weeklyCard.undatedVariable)}</div><div>固定費: ${formatYen(weeklyCard.undatedFixed)}</div></div>`
        : "");
  };

  const renderWealthDashboard = () => {
    if (!el.wealthRunwayMonths) return;
    const latest = records.length > 0 ? records[records.length - 1] : null;
    const m = window.KakeiboLogic.calcWealthMetrics(latest);

    el.wealthPhaseBadge.textContent = m.phaseLabel;
    el.wealthRunwayMonths.textContent = `${m.runwayMonths.toFixed(1)} ヶ月`;
    el.wealthRunwaySub.textContent = `現金 ${formatYen(m.cashTotal)} ÷ 月生活費 ${formatYen(window.KakeiboLogic.WEALTH_CONSTITUTION.monthlyBase)}`;
    el.wealthEnoughPct.textContent = `${m.enoughPercent.toFixed(1)} %`;
    el.wealthEnoughDiff.textContent = m.enoughDiff > 0 ? `あと ${formatYen(m.enoughDiff)} で満喫旅へ` : "🎉 目標達成！旅の計画を立てよう";
    el.wealthDefensePct.textContent = `${m.defensePercent.toFixed(1)} %`;
    el.wealthDefenseSub.textContent = m.defenseDiff === 0 ? "✅ 6ヶ月防衛ライン達成！" : `目標 ${formatYen(m.defenseGoal)}（あと ${formatYen(m.defenseDiff)}）`;
    el.wealthBarLabel.textContent = `${formatYen(m.cashTotal)} / ${formatYen(m.enoughGoal)}`;
    el.wealthProgressBar.style.width = `${m.enoughPercent}%`;

    el.wealthGrossAssets.textContent = formatYen(m.grossAssets);
    el.wealthScholarshipDebt.textContent = `-${formatYen(m.scholarshipDebt)}`;
    el.wealthNetWorth.textContent = formatYen(m.netWorth, m.netWorth < 0);
    el.wealthNetWorth.className = `kpi-value ${m.netWorth >= 0 ? "surplus" : "expense"}`;

    el.wealthBucketDefenseVal.textContent = `${formatYen(m.defenseBucket)} / ${formatYen(m.defenseGoal)}`;
    el.wealthBucketDefenseBar.style.width = `${m.defenseBucketPercent}%`;
    el.wealthBucketTravelVal.textContent = `${formatYen(m.travelBucket)} / ${formatYen(m.travelGoal)}`;
    el.wealthBucketTravelBar.style.width = `${m.travelBucketPercent}%`;

    el.wealthCoreBar.style.width = `${m.corePercent}%`;
    el.wealthCoreBar.textContent = m.corePercent >= 15 ? `コア ${m.corePercent.toFixed(0)}%` : "";
    el.wealthConvBar.style.width = `${m.convictionPercent}%`;
    el.wealthConvBar.textContent = m.convictionPercent >= 10 ? `確信 ${m.convictionPercent.toFixed(0)}%` : "";

    if (m.investTotal === 0) {
      el.wealthInvestStatus.textContent = "投資データ未入力（月次入力でNISA・個別株を記録できます）";
    } else if (m.isConvictionOverLimit) {
      el.wealthInvestStatus.textContent = `⚠️ 個別株（確信枠）が ${m.convictionPercent}% です（憲法上限20%を超過中・NISA優先推奨）`;
    } else {
      el.wealthInvestStatus.textContent = `✅ コア(NISA) ${formatYen(m.nisaBalance)} / 確信枠(個別株) ${formatYen(m.stockBalance)}（上限20%以内）`;
    }

    if (el.specialEventsAlert && el.specialEventsAlertText) {
      const currentYm = getTodayString().slice(0, 7);
      const upcoming = window.KakeiboLogic.getUpcomingSpecialEvents(specialEvents, currentYm, 2);
      if (upcoming.length > 0) {
        el.specialEventsAlertText.textContent = upcoming
          .map((ev) => `【${ev.target_month}】${ev.title}（${formatYen(ev.estimated_amount ?? ev.amount ?? 0)}）`)
          .join(" ／ ");
        el.specialEventsAlert.hidden = false;
      } else {
        el.specialEventsAlert.hidden = true;
      }
    }
  };

  const renderDashboard = () => {
    renderWealthDashboard();
    renderCurrentMonthCockpit();
    updateSelectors();
    const selectedYear = el.analysisYear.value;
    el.chartYearLabel.textContent = selectedYear;

    const yearRecords = records.filter((r) => r.month.startsWith(`${selectedYear}-`));
    let sumIn = 0;
    let sumOut = 0;
    yearRecords.forEach((r) => {
      const t = calcRecordTotals(r);
      sumIn += t.totalIncome;
      sumOut += t.totalExpense;
    });
    const sumBal = sumIn - sumOut;
    const count = yearRecords.length;
    const rate = sumIn > 0 ? ((sumBal / sumIn) * 100).toFixed(1) : "0.0";

    el.kpiAnnualIncome.textContent = formatYen(sumIn);
    el.kpiIncomeAvg.textContent = `月平均 ${formatYen(count ? Math.round(sumIn / count) : 0)}（${count}ヶ月分）`;
    el.kpiAnnualExpense.textContent = formatYen(sumOut);
    el.kpiExpenseAvg.textContent = `月平均 ${formatYen(count ? Math.round(sumOut / count) : 0)}（基準 ${formatYen(BUDGET.totalBase)}）`;
    el.kpiAnnualBalance.textContent = formatYen(sumBal, true);
    el.kpiAnnualBalance.className = `kpi-value ${sumBal >= 0 ? "surplus" : "deficit"}`;
    el.kpiSavingsRate.textContent = `貯蓄率 ${rate}%`;

    if (records.length > 0) {
      const latest = records[records.length - 1];
      const lt = calcRecordTotals(latest);
      el.kpiLatestAssets.textContent = formatYen(lt.totalAssets);
      el.kpiLatestMonth.textContent = `対象月: ${latest.month}（銀行計 ${formatYen(lt.bankAssets)}）`;
      el.kpiLatestNisa.textContent = lt.stockBalance > 0
        ? `NISA: ${formatYen(lt.nisaBalance)}（損益 ${formatYen(lt.nisaGain, true)}）＋株 ${formatYen(lt.stockBalance)}`
        : `NISA評価額: ${formatYen(lt.nisaBalance)}（損益 ${formatYen(lt.nisaGain, true)}）`;
    } else {
      el.kpiLatestAssets.textContent = "¥0";
      el.kpiLatestMonth.textContent = "対象月: データなし";
      el.kpiLatestNisa.textContent = "NISA評価額: ¥0（損益 ±¥0）";
    }

    // 年次比較表
    el.yearlyTbody.innerHTML = "";
    if (records.length === 0) {
      el.yearlyTbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;">データがありません</td></tr>`;
    } else {
      const byYear = {};
      records.forEach((r) => {
        const y = r.month.slice(0, 4);
        (byYear[y] = byYear[y] || []).push(r);
      });
      Object.keys(byYear)
        .sort((a, b) => b.localeCompare(a))
        .forEach((y) => {
          const list = byYear[y];
          const yIn = list.reduce((s, r) => s + calcRecordTotals(r).totalIncome, 0);
          const yOut = list.reduce((s, r) => s + calcRecordTotals(r).totalExpense, 0);
          const net = yIn - yOut;
          const yRate = yIn > 0 ? ((net / yIn) * 100).toFixed(1) : "0.0";
          const lastAssets = calcRecordTotals(list[list.length - 1]).totalAssets;
          const tr = document.createElement("tr");
          tr.innerHTML = `
            <td><strong>${y}年</strong></td>
            <td>${list.length}ヶ月</td>
            <td class="num income">${formatYen(yIn)}</td>
            <td class="num expense">${formatYen(yOut)}</td>
            <td class="num ${net >= 0 ? "surplus" : "deficit"}"><strong>${formatYen(net, true)}</strong></td>
            <td class="num">${yRate}%</td>
            <td class="num total-asset"><strong>${formatYen(lastAssets)}</strong></td>
          `;
          el.yearlyTbody.appendChild(tr);
        });
    }

    // 棒・折れ線グラフ
    const monthlyFallback = $("monthlyChartFallback");
    const assetsFallback = $("assetsChartFallback");
    if (typeof Chart === "undefined") {
      monthlyFallback.hidden = false;
      assetsFallback.hidden = false;
      return;
    }
    monthlyFallback.hidden = true;
    assetsFallback.hidden = true;

    const inc = new Array(12).fill(0);
    const exp = new Array(12).fill(0);
    const bal = new Array(12).fill(0);
    yearRecords.forEach((r) => {
      const idx = parseInt(r.month.slice(5, 7), 10) - 1;
      if (idx >= 0 && idx < 12) {
        const t = calcRecordTotals(r);
        inc[idx] = t.totalIncome;
        exp[idx] = t.totalExpense;
        bal[idx] = t.balance;
      }
    });

    const yenTick = { callback: (v) => `¥${Number(v).toLocaleString("ja-JP")}` };
    mountChart("monthly", "monthlyChart", {
      data: {
        labels: Array.from({ length: 12 }, (_, i) => `${i + 1}月`),
        datasets: [
          { type: "bar", label: "確定収入", data: inc, backgroundColor: "rgba(5, 150, 105, 0.72)", borderRadius: 4 },
          { type: "bar", label: "確定支出", data: exp, backgroundColor: "rgba(220, 38, 38, 0.72)", borderRadius: 4 },
          { type: "line", label: "確定黒字（赤字）", data: bal, borderColor: "#2563eb", backgroundColor: "#2563eb", borderWidth: 2, tension: 0.2 },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false }, scales: { y: { ticks: yenTick } } },
    });

    mountChart("assets", "assetsChart", {
      data: {
        labels: records.map((r) => r.month),
        datasets: [
          { type: "bar", label: "三井住友銀行", data: records.map((r) => r.balances?.smbc || 0), backgroundColor: "rgba(16, 185, 129, 0.75)", stack: "accounts" },
          { type: "bar", label: "りそな銀行", data: records.map((r) => r.balances?.resona || 0), backgroundColor: "rgba(59, 130, 246, 0.75)", stack: "accounts" },
          { type: "bar", label: "楽天銀行", data: records.map((r) => r.balances?.rakuten || 0), backgroundColor: "rgba(245, 158, 11, 0.75)", stack: "accounts" },
          { type: "bar", label: "NISA評価額", data: records.map((r) => r.balances?.nisaBalance || 0), backgroundColor: "rgba(236, 72, 153, 0.75)", stack: "accounts" },
          { type: "line", label: "総資産合計", data: records.map((r) => calcRecordTotals(r).totalAssets), borderColor: "#7c3aed", backgroundColor: "#7c3aed", borderWidth: 2.5, tension: 0.2 },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false }, scales: { x: { stacked: true }, y: { stacked: true, ticks: yenTick } } },
    });

    renderBudgetAndDonuts();
  };

  // ========================================================================
  // 毎日の記録（日次）
  // ========================================================================
  const renderDailyCalendar = (filterMonth, filtered) => {
    if (!el.dailyCalendarGrid) return;
    const [yy, mm] = filterMonth.split("-").map(Number);
    if (!yy || !mm) return;
    const daysInMonth = new Date(yy, mm, 0).getDate();
    const todayStr = getTodayString();
    const byDate = {};
    filtered.forEach((r) => {
      if (!byDate[r.date]) byDate[r.date] = { cash: 0, wasteAmt: 0, isWaste: false, count: 0 };
      byDate[r.date].cash += r.cashAmount || 0;
      byDate[r.date].wasteAmt += r.wasteAmount || 0;
      if (r.isWasteful || (r.wasteAmount || 0) > 0) byDate[r.date].isWaste = true;
      byDate[r.date].count += 1;
    });

    el.dailyCalendarGrid.innerHTML = "";
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateStr = `${filterMonth}-${String(d).padStart(2, "0")}`;
      const info = byDate[dateStr];
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "cal-day";
      if (info) cell.classList.add(info.isWaste ? "ng" : "ok");
      if (dateStr === todayStr) cell.classList.add("today");
      cell.innerHTML = `<span class="cal-day-num">${d}日</span><span class="cal-day-amt">${info ? formatYen(info.cash) : "未"}</span>`;
      cell.addEventListener("click", () => {
        el.dailyEditId.value = "";
        el.dailyDate.value = dateStr;
        el.dailyFormTitle.textContent = `${dateStr} の記録を追加`;
        el.dailyCash.focus();
      });
      el.dailyCalendarGrid.appendChild(cell);
    }
  };

  const renderDailySection = () => {
    const filterMonth = el.dailyFilterMonth.value || getTodayString().slice(0, 7);
    const filtered = dailyRecords.filter((r) => r.date.startsWith(filterMonth));
    renderDailyCalendar(filterMonth, filtered);
    const sumCash = filtered.reduce((s, r) => s + (r.cashAmount || 0), 0);
    const wasteList = filtered.filter((r) => r.isWasteful || (r.wasteAmount || 0) > 0);
    const wasteCount = wasteList.length;
    const wasteTotal = filtered.reduce((s, r) => s + (r.wasteAmount || 0), 0);
    const wasteRatio = sumCash > 0 ? ((wasteTotal / sumCash) * 100).toFixed(1) : "0.0";
    const cleanRate = filtered.length ? (((filtered.length - wasteCount) / filtered.length) * 100).toFixed(1) : "100.0";
    const avgCash = filtered.length ? Math.round(sumCash / filtered.length) : 0;

    el.dailyKpiCash.textContent = formatYen(sumCash);
    el.dailyKpiCashSub.textContent = `1回あたり平均: ${formatYen(avgCash)}（家計10万は月初出金で別枠）`;
    el.dailyKpiPace.textContent = `記録件数: ${filtered.length}件（無駄遣い ${wasteCount}回）`;

    el.dailyKpiWasteAmount.textContent = formatYen(wasteTotal);
    el.dailyKpiWasteRatio.textContent = `現金利用の ${wasteRatio}% ／ 無駄遣い ${wasteCount}回`;
    el.dailyKpiCleanRate.textContent = `${cleanRate}%`;
    el.dailyKpiCount.textContent = `記録 ${filtered.length}件（無駄遣いあり: ${wasteCount}回）`;

    const displayList = el.dailyFilterWasteOnly?.checked ? wasteList : filtered;
    el.dailyRecordCount.textContent = `${displayList.length}件`;
    el.dailyListTbody.innerHTML = "";

    if (displayList.length === 0) {
      el.dailyListTbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;">${filterMonth} の該当記録はまだありません</td></tr>`;
      return;
    }

    displayList.forEach((rec) => {
      const tr = document.createElement("tr");
      appendCell(tr, rec.date).innerHTML = `<strong>${rec.date}</strong>`;
      appendCell(tr, formatYen(rec.cashAmount), "num expense");

      const isWaste = rec.isWasteful || (rec.wasteAmount || 0) > 0;
      const wasteTd = document.createElement("td");
      wasteTd.innerHTML = `<span class="badge-waste ${isWaste ? "ng" : "ok"}">${isWaste ? "あり" : "なし"}</span>`;
      tr.appendChild(wasteTd);

      const wasteAmt = rec.wasteAmount || 0;
      appendCell(tr, wasteAmt > 0 ? formatYen(wasteAmt) : "-", `num ${wasteAmt > 0 ? "expense" : ""}`);

      appendCell(tr, rec.memo || "-", "memo-cell");

      const actTd = document.createElement("td");
      const wrap = document.createElement("div");
      wrap.className = "action-btns";
      const editBtn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-sm btn-outline", textContent: "編集" });
      editBtn.onclick = () => {
        el.dailyEditId.value = rec.id;
        el.dailyDate.value = rec.date;
        el.dailyCash.value = rec.cashAmount;
        el.dailyWasteAmount.value = rec.wasteAmount ?? 0;
        el.dailyMemo.value = rec.memo || "";
        const rad = document.querySelector(`input[name="daily-waste"][value="${Boolean(rec.isWasteful)}"]`);
        if (rad) rad.checked = true;
        el.dailyFormTitle.textContent = `日次記録の編集（${rec.date}）`;
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
      const delBtn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-sm btn-danger-outline", textContent: "削除" });
      delBtn.onclick = async () => {
        if (!confirm(`${rec.date}（${formatYen(rec.cashAmount)}）の記録を削除しますか？`)) return;
        if (isCloudMode) {
          const { error } = await supabaseClient.from("daily_records").delete().eq("id", rec.id);
          if (error) return alert(`削除に失敗しました: ${error.message}`);
        }
        writeLocalWasteAmount(rec.id, 0);
        dailyRecords = dailyRecords.filter((r) => r.id !== rec.id);
        if (!isCloudMode) saveLocalData();
        renderDailySection();
        renderDashboard();
        renderEntryDailyHint();
        showToast("日次記録を削除しました");
      };
      wrap.append(editBtn, delBtn);
      actTd.appendChild(wrap);
      tr.appendChild(actTd);
      el.dailyListTbody.appendChild(tr);
    });
  };

  const resetDailyForm = (keepDate = "") => {
    el.dailyForm.reset();
    el.dailyEditId.value = "";
    el.dailyDate.value = /^\d{4}-\d{2}-\d{2}$/.test(keepDate) ? keepDate : getTodayString();
    el.dailyCash.value = 0;
    el.dailyWasteAmount.value = 0;
    el.dailyMemo.value = "";
    const noWaste = document.querySelector('input[name="daily-waste"][value="false"]');
    if (noWaste) noWaste.checked = true;
    el.dailyFormTitle.textContent = "今日の記録を追加";
  };

  const saveDailyRecordPayload = async ({ editId, date, cashAmount, isWasteful, wasteAmount, memo }) => {
    const updatedAt = new Date().toISOString();
    if (isCloudMode) {
      const baseFields = { date, cash_amount: cashAmount, is_wasteful: isWasteful, memo, updated_at: updatedAt };
      const fullFields = { ...baseFields, waste_amount: wasteAmount };
      if (editId) {
        let { data, error } = await supabaseClient.from("daily_records").update(fullFields).eq("id", editId).select().single();
        if (error && error.message.includes("waste_amount")) {
          const fb = await supabaseClient.from("daily_records").update(baseFields).eq("id", editId).select().single();
          data = fb.data;
          error = fb.error;
          if (!error && wasteAmount > 0) {
            showToast("基本データを保存しました（無駄遣い額のクラウド保存には supabase_v4_setup.sql の実行が必要です）");
          }
        }
        if (error) return alert(`更新に失敗しました: ${error.message}`);
        writeLocalWasteAmount(editId, wasteAmount);
        const idx = dailyRecords.findIndex((r) => r.id === editId);
        if (idx >= 0) dailyRecords[idx] = { ...dbRowToDaily(data), wasteAmount };
      } else {
        let { data, error } = await supabaseClient
          .from("daily_records")
          .insert({ user_id: currentUser.id, ...fullFields })
          .select()
          .single();
        if (error && error.message.includes("waste_amount")) {
          const fb = await supabaseClient
            .from("daily_records")
            .insert({ user_id: currentUser.id, ...baseFields })
            .select()
            .single();
          data = fb.data;
          error = fb.error;
          if (!error && wasteAmount > 0) {
            showToast("基本データを保存しました（無駄遣い額のクラウド保存には supabase_v4_setup.sql の実行が必要です）");
          }
        }
        if (error) return alert(`保存に失敗しました: ${error.message}`);
        writeLocalWasteAmount(data.id, wasteAmount);
        dailyRecords.unshift({ ...dbRowToDaily(data), wasteAmount });
      }
    } else {
      if (editId) {
        const idx = dailyRecords.findIndex((r) => r.id === editId);
        if (idx >= 0) dailyRecords[idx] = { id: editId, date, cashAmount, isWasteful, wasteAmount, memo, updatedAt };
      } else {
        dailyRecords.unshift({ id: generateId(), date, cashAmount, isWasteful, wasteAmount, memo, updatedAt });
      }
      saveLocalData();
    }

    sortAllRecords();
    el.dailyFilterMonth.value = date.slice(0, 7);
    resetDailyForm(editId ? "" : date);
    renderDailySection();
    renderDashboard();
    renderEntryDailyHint();
    showToast(`${date} の記録を保存しました`);
  };

  const handleDailySubmit = async (e) => {
    e.preventDefault();
    const date = el.dailyDate.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return alert("日付を正しく入力してください。");

    const editId = el.dailyEditId.value;
    const cashAmount = toNonNegativeInt(el.dailyCash.value);
    const wasteAmount = toNonNegativeInt(el.dailyWasteAmount.value);
    const radioVal = document.querySelector('input[name="daily-waste"]:checked')?.value === "true";
    const isWasteful = radioVal || wasteAmount > 0;
    const memo = el.dailyMemo.value.trim();

    await saveDailyRecordPayload({ editId, date, cashAmount, isWasteful, wasteAmount, memo });
  };

  const handleDailyNoMoney = async () => {
    const today = getTodayString();
    await saveDailyRecordPayload({
      editId: "",
      date: today,
      cashAmount: 0,
      isWasteful: false,
      wasteAmount: 0,
      memo: "ノーマネーデー",
    });
  };

  // ========================================================================
  // 月次入力・一覧
  // ========================================================================
  const updateLiveSummary = () => {
    const income = toNonNegativeInt(el.inSalary.value) + toNonNegativeInt(el.inTransport.value) + toNonNegativeInt(el.inOther.value);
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
      toNonNegativeInt(el.balRakuten.value) +
      toNonNegativeInt(el.balNisa.value) +
      toNonNegativeInt(el.balStock?.value);

    el.liveIncome.textContent = formatYen(income);
    el.liveExpense.textContent = formatYen(expense);
    el.liveBalance.textContent = formatYen(balance, true);
    el.liveBalance.className = balance >= 0 ? "surplus" : "deficit";
    el.liveAssets.textContent = formatYen(assets);
  };

  const renderEntryDailyHint = () => {
    if (!el.entryDailyHint) return;
    const month = el.inputMonth.value;
    if (!/^\d{4}-\d{2}$/.test(month)) {
      el.entryDailyHint.textContent = "";
      return;
    }
    const list = dailyRecords.filter((d) => d.date.startsWith(month));
    if (list.length === 0) {
      el.entryDailyHint.textContent = `📅 ${month} の毎日記録はまだありません。`;
      return;
    }
    const cash = list.reduce((s, d) => s + (d.cashAmount || 0), 0);
    const waste = list.reduce((s, d) => s + (d.wasteAmount || 0), 0);
    const wasteCnt = list.filter((d) => d.isWasteful || (d.wasteAmount || 0) > 0).length;
    el.entryDailyHint.textContent = `📅 ${month} の毎日記録参考：現金利用計 ${formatYen(cash)}（${list.length}件）／ 無駄遣い計 ${formatYen(waste)}（${wasteCnt}回）`;
  };

  const handleCopyPrevMonth = () => {
    const targetMonth = el.inputMonth.value;
    const prevCandidates = records.filter((r) => !targetMonth || r.month < targetMonth);
    const src = prevCandidates.length ? prevCandidates[prevCandidates.length - 1] : records[records.length - 1];
    if (!src) return showToast("コピー元の月次データがまだありません");

    el.inSalary.value = src.income?.salary ?? 0;
    el.inTransport.value = src.income?.transport ?? 0;
    el.inOther.value = src.income?.other ?? 0;
    el.outHousehold.value = src.expense?.household ?? BUDGET.householdCash;
    el.outScholarship.value = src.expense?.scholarship ?? 0;
    el.outRakuten.value = src.expense?.rakutenCard ?? 0;
    el.outPaypay.value = src.expense?.paypayCard ?? 0;
    el.outSpot.value = src.expense?.spot ?? 0;
    el.outSpotMemo.value = src.expense?.spotMemo || "";
    el.balSmbc.value = src.balances?.smbc ?? 0;
    el.balResona.value = src.balances?.resona ?? 0;
    el.balRakuten.value = src.balances?.rakuten ?? 0;
    el.balNisaPrincipal.value = src.balances?.nisaPrincipal ?? 0;
    el.balNisa.value = src.balances?.nisaBalance ?? 0;
    if (el.balStock) el.balStock.value = src.balances?.stockBalance ?? 0;
    if (el.balScholarshipDebt) el.balScholarshipDebt.value = src.balances?.scholarshipDebt ?? 0;
    updateLiveSummary();
    showToast(`${src.month} の数値をコピーしました（金額を確認して保存してください）`);
  };

  const resetForm = () => {
    el.form.reset();
    el.inputMonth.value = getTodayString().slice(0, 7);
    el.outHousehold.value = BUDGET.householdCash;
    [el.inSalary, el.inTransport, el.inOther, el.outScholarship, el.outRakuten, el.outPaypay, el.outSpot, el.balSmbc, el.balResona, el.balRakuten, el.balNisaPrincipal, el.balNisa, el.balStock, el.balScholarshipDebt].forEach(
      (i) => { if (i) i.value = 0; }
    );
    el.outSpotMemo.value = "";
    el.inputMemo.value = "";
    el.formTitle.textContent = "月次確定データ入力";
    updateLiveSummary();
    renderEntryDailyHint();
  };

  const copyFixedMastersToForm = () => {
    const masters = fixedCostMasters.length > 0 ? fixedCostMasters : window.KakeiboLogic.DEFAULT_FIXED_COST_MASTERS;
    const mapped = window.KakeiboLogic.mapFixedCostMastersToMonthlyExpense(masters);
    if (mapped.copiedCount === 0) {
      return showToast("コピー対象の月額固定費マスタがありません");
    }

    const hasExistingExpense =
      toNonNegativeInt(el.outScholarship.value) > 0 ||
      toNonNegativeInt(el.outRakuten.value) > 0 ||
      toNonNegativeInt(el.outPaypay.value) > 0 ||
      toNonNegativeInt(el.outSpot.value) > 0 ||
      (toNonNegativeInt(el.outHousehold.value) > 0 && toNonNegativeInt(el.outHousehold.value) !== BUDGET.householdCash);

    if (hasExistingExpense) {
      const previewParts = [
        `家計: ${formatYen(mapped.household)}`,
        `奨学金: ${formatYen(mapped.scholarship)}`,
        `楽天カード: ${formatYen(mapped.rakutenCard)}`,
        `PayPayカード: ${formatYen(mapped.paypayCard)}`,
      ];
      if (mapped.spot > 0) previewParts.push(`その他: ${formatYen(mapped.spot)}`);
      if (!confirm(`現在の支出欄を固定費マスタの基準額で上書きしますか？\n（${previewParts.join(" / ")}）\n※別枠（年払い）は除外されます。`)) {
        return;
      }
    }

    el.outHousehold.value = mapped.household;
    el.outScholarship.value = mapped.scholarship;
    el.outRakuten.value = mapped.rakutenCard;
    el.outPaypay.value = mapped.paypayCard;
    if (mapped.spot > 0) {
      el.outSpot.value = mapped.spot;
      if (mapped.spotMemo) el.outSpotMemo.value = mapped.spotMemo;
    } else if (hasExistingExpense) {
      el.outSpot.value = 0;
    }
    updateLiveSummary();
    showToast(`固定費マスタ（${mapped.copiedCount}項目）を支出へコピーしました（合計 ${formatYen(mapped.total)}）`);
  };

  const editRecord = (month) => {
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
    el.outSpotMemo.value = rec.expense?.spotMemo || "";
    el.balSmbc.value = rec.balances?.smbc ?? 0;
    el.balResona.value = rec.balances?.resona ?? 0;
    el.balRakuten.value = rec.balances?.rakuten ?? 0;
    el.balNisaPrincipal.value = rec.balances?.nisaPrincipal ?? 0;
    el.balNisa.value = rec.balances?.nisaBalance ?? 0;
    if (el.balStock) el.balStock.value = rec.balances?.stockBalance ?? 0;
    if (el.balScholarshipDebt) el.balScholarshipDebt.value = rec.balances?.scholarshipDebt ?? 0;
    el.inputMemo.value = rec.memo || "";
    el.formTitle.textContent = `月次データの編集（${rec.month}）`;
    updateLiveSummary();
    switchTab("entry");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const renderMonthlyList = () => {
    el.recordCount.textContent = `${records.length}件`;
    el.monthlyListTbody.innerHTML = "";
    if (records.length === 0) {
      el.monthlyListTbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;">登録されたデータがありません</td></tr>`;
      return;
    }

    [...records].reverse().forEach((rec) => {
      const t = calcRecordTotals(rec);
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${rec.month}</strong></td>
        <td class="num income">${formatYen(t.totalIncome)}</td>
        <td class="num expense">${formatYen(t.totalExpense)}</td>
        <td class="num ${t.balance >= 0 ? "surplus" : "deficit"}"><strong>${formatYen(t.balance, true)}</strong></td>
        <td class="num total-asset"><strong>${formatYen(t.totalAssets)}</strong></td>
      `;
      const spotLabel = rec.expense?.spot > 0 && rec.expense?.spotMemo ? `[スポット: ${rec.expense.spotMemo}]` : "";
      const memoText = [spotLabel, rec.memo || ""].filter(Boolean).join(" ") || "-";
      appendCell(tr, memoText, "memo-cell");

      const actTd = document.createElement("td");
      const wrap = document.createElement("div");
      wrap.className = "action-btns";
      const editBtn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-sm btn-outline", textContent: "編集" });
      editBtn.onclick = () => editRecord(rec.month);
      const delBtn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-sm btn-danger-outline", textContent: "削除" });
      delBtn.onclick = async () => {
        if (!confirm(`${rec.month} のデータを削除してもよろしいですか？`)) return;
        if (isCloudMode) {
          const { error } = await supabaseClient.from("monthly_records").delete().eq("month", rec.month);
          if (error) return alert(`削除に失敗しました: ${error.message}`);
        }
        records = records.filter((r) => r.month !== rec.month);
        if (!isCloudMode) saveLocalData();
        renderAll();
        showToast(`${rec.month} のデータを削除しました`);
      };
      wrap.append(editBtn, delBtn);
      actTd.appendChild(wrap);
      tr.appendChild(actTd);
      el.monthlyListTbody.appendChild(tr);
    });
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    const month = el.inputMonth.value;
    if (!/^\d{4}-\d{2}$/.test(month)) return alert("対象年月を正しく入力してください（例: 2026-11）。");

    const newRecord = {
      month,
      income: { salary: toNonNegativeInt(el.inSalary.value), transport: toNonNegativeInt(el.inTransport.value), other: toNonNegativeInt(el.inOther.value) },
      expense: {
        household: toNonNegativeInt(el.outHousehold.value),
        scholarship: toNonNegativeInt(el.outScholarship.value),
        rakutenCard: toNonNegativeInt(el.outRakuten.value),
        paypayCard: toNonNegativeInt(el.outPaypay.value),
        spot: toNonNegativeInt(el.outSpot.value),
        spotMemo: el.outSpotMemo.value.trim(),
      },
      balances: {
        smbc: toNonNegativeInt(el.balSmbc.value),
        resona: toNonNegativeInt(el.balResona.value),
        rakuten: toNonNegativeInt(el.balRakuten.value),
        nisaPrincipal: toNonNegativeInt(el.balNisaPrincipal.value),
        nisaBalance: toNonNegativeInt(el.balNisa.value),
        stockBalance: toNonNegativeInt(el.balStock?.value),
        scholarshipDebt: toNonNegativeInt(el.balScholarshipDebt?.value),
      },
      memo: el.inputMemo.value.trim(),
      updatedAt: new Date().toISOString(),
    };

    writeLocalSpotMemo(month, newRecord.expense.spotMemo);

    let includeNisa = true;
    let includeSpotMemo = true;
    let includeWealthV6 = true;
    if (isCloudMode) {
      let error = null;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const res = await supabaseClient
          .from("monthly_records")
          .upsert(monthlyToDbRow(newRecord, includeNisa, includeSpotMemo, includeWealthV6), { onConflict: "user_id,month" });
        error = res.error;
        if (!error) break;
        const next = window.KakeiboLogic.resolveMonthlyWealthUpsertFallback(error.message, {
          includeNisa,
          includeSpotMemo,
          includeWealthV6,
        });
        if (!next.shouldRetry) break;
        includeNisa = next.includeNisa;
        includeSpotMemo = next.includeSpotMemo;
        includeWealthV6 = next.includeWealthV6;
      }
      if (error) return alert(`保存に失敗しました: ${error.message}`);
      dbMissingNisaColumns = !includeNisa;
      dbMissingWealthV6Columns = !includeWealthV6;
      updateNisaSyncNotice();
      updateWealthV6SyncNotice();
    }

    writeLocalNisaBalance(month, newRecord.balances.nisaPrincipal, newRecord.balances.nisaBalance, isCloudMode && !includeNisa);
    writeLocalWealthV6(month, newRecord.balances.stockBalance, newRecord.balances.scholarshipDebt, isCloudMode && !includeWealthV6);

    const idx = records.findIndex((r) => r.month === month);
    if (idx >= 0) records[idx] = newRecord;
    else records.push(newRecord);
    sortAllRecords();
    if (!isCloudMode) saveLocalData();
    renderAll();
    el.formTitle.textContent = `月次データの編集（${month}）`;
    if (isCloudMode && !includeNisa) {
      showToast(`${month} を保存しました（NISAはこのブラウザ内に保存済み。他端末同期には supabase_v2_setup.sql の実行が必要です）`);
    } else if (isCloudMode && !includeSpotMemo) {
      showToast(`${month} を保存しました（スポットメモはこのブラウザ内に保存済み。他端末同期には supabase_v3_setup.sql の実行が必要です）`);
    } else {
      showToast(`${month} のデータを保存しました`);
    }
  };

  // ========================================================================
  // AI分析・カード明細・利用ログ
  // ========================================================================
  const saveAiCardItems = async (targetMonth, nextItems, toastMessage) => {
    const cleanItems = window.KakeiboLogic.dedupeCardItems(nextItems, targetMonth);
    const { rakutenTotal, paypayTotal } = window.KakeiboLogic.calcCardTotals(cleanItems);
    const existing = aiReports.find((r) => r.month === targetMonth);
    const reportObj = {
      month: targetMonth,
      rakuten_total: rakutenTotal,
      paypay_total: paypayTotal,
      card_items: cleanItems,
      analysis_summary: existing?.analysis_summary || "",
      current_month_goal: existing?.current_month_goal || "",
      next_month_goal: existing?.next_month_goal || "",
      updated_at: new Date().toISOString(),
    };

    if (isCloudMode && supabaseClient) {
      const { error } = await upsertAiReportCloudSafe(reportObj);
      if (error) return alert(`明細の保存に失敗しました: ${error.message}`);
      await loadCloudData();
    } else {
      const idx = aiReports.findIndex((r) => r.month === targetMonth);
      if (idx >= 0) aiReports[idx] = reportObj;
      else aiReports.push(reportObj);
      saveLocalData();
    }

    editingCardItemIndex = -1;
    pendingNewCardItem = null;
    renderAll();
    if (toastMessage) showToast(toastMessage);
  };

  const renderAiSection = () => {
    const targetMonth = el.aiTargetMonth.value || getTodayString().slice(0, 7);
    el.aiReportMonthLabel.textContent = targetMonth;
    const report = aiReports.find((r) => r.month === targetMonth);
    const rakutenTotal = report?.rakuten_total || 0;
    const paypayTotal = report?.paypay_total || 0;
    const items = Array.isArray(report?.card_items) ? report.card_items : [];
    const currentGoalInfo = window.KakeiboLogic.resolveCurrentMonthGoal(aiReports, targetMonth);

    el.aiRakutenTotal.textContent = formatYen(rakutenTotal);
    el.aiPaypayTotal.textContent = formatYen(paypayTotal);
    if (el.aiCurrentGoal) {
      el.aiCurrentGoal.value = currentGoalInfo.goal || "";
    }
    if (el.aiCurrentGoalSource) {
      el.aiCurrentGoalSource.className = "goal-source-badge";
      if (currentGoalInfo.source === "current_month") {
        el.aiCurrentGoalSource.textContent = "今月専用・週次見直し済";
        el.aiCurrentGoalSource.classList.add("weekly");
      } else if (currentGoalInfo.source === "prev_month_next_goal") {
        el.aiCurrentGoalSource.textContent = `先月 ${currentGoalInfo.sourceMonth} から引継中`;
        el.aiCurrentGoalSource.classList.add("inherited");
      } else {
        el.aiCurrentGoalSource.textContent = "未設定";
      }
    }
    updateCurrentGoalSyncNotice();
    el.aiAnalysisSummary.value = report?.analysis_summary || "";
    el.aiNextGoal.value = report?.next_month_goal || "";
    const hideApply = rakutenTotal === 0 && paypayTotal === 0;
    const nextMonth = window.KakeiboLogic.getNextMonthString(targetMonth);
    el.btnApplyCardTotals.hidden = hideApply;
    el.btnApplyCardTotals.textContent = `${targetMonth}（利用月）へ反映`;
    if (el.btnApplyCardTotalsNext) {
      el.btnApplyCardTotalsNext.hidden = hideApply || !nextMonth;
      if (nextMonth) el.btnApplyCardTotalsNext.textContent = `${nextMonth}（翌月引落）へ反映`;
    }

    if (el.aiCardBreakdownHint) {
      if (items.length > 0) {
        const bd = window.KakeiboLogic.calcCardFixedVsVariable(items, fixedCostMasters);
        const diffVar = BUDGET.cardLimit - bd.variableTotal;
        el.aiCardBreakdownHint.textContent =
          `💡 明細内訳：固定費・サブスク分 ${formatYen(bd.fixedTotal)}（${bd.fixedItemsCount}件）／ 実質変動費 ${formatYen(bd.variableTotal)}（${bd.variableItemsCount}件・通常枠 ${formatYen(BUDGET.cardLimit)} との差 ${formatYen(diffVar, true)}）`;
      } else {
        el.aiCardBreakdownHint.textContent = "";
      }
    }

    const createInlineInput = (value, type = "text", extraClass = "", placeholder = "") => {
      const input = document.createElement("input");
      input.type = type;
      input.value = value;
      input.className = `inline-edit-input ${extraClass}`.trim();
      if (placeholder) input.placeholder = placeholder;
      return input;
    };

    const renderCardTable = (tbody, countEl, cardName, label) => {
      const indexedList = items
        .map((it, idx) => ({ item: it, origIndex: idx }))
        .filter(({ item }) => window.KakeiboLogic.normalizeCardName(item.card) === cardName);
      const hasPending = pendingNewCardItem && pendingNewCardItem.month === targetMonth && pendingNewCardItem.card === cardName;

      countEl.textContent = `${indexedList.length}件`;
      tbody.innerHTML = "";

      if (indexedList.length === 0 && !hasPending) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#64748b;">${targetMonth} の${label}明細はまだありません</td></tr>`;
        return;
      }

      const appendEditableRow = (it, origIndex, isNew) => {
        const tr = document.createElement("tr");
        const inDate = createInlineInput(it.date || `${targetMonth}-01`, "text", "", "YYYY-MM-DD");
        const inMerchant = createInlineInput(it.merchant || "", "text", "", "利用店名・内容");
        const inCategory = createInlineInput(it.category || "その他", "text", "", "食費・趣味等");
        const inAmount = createInlineInput(String(toSignedInt(it.amount)), "number", "num", "金額");

        [inDate, inMerchant, inCategory, inAmount].forEach((inp) => {
          const td = document.createElement("td");
          td.appendChild(inp);
          tr.appendChild(td);
        });

        const tdAct = document.createElement("td");
        tdAct.className = "table-actions";
        const btnSave = document.createElement("button");
        btnSave.type = "button";
        btnSave.className = "btn btn-sm btn-primary";
        btnSave.textContent = "保存";
        btnSave.addEventListener("click", async () => {
          const merchant = inMerchant.value.trim();
          if (!merchant) return alert("利用店名・内容を入力してください");
          const updated = {
            date: window.KakeiboLogic.normalizeCardDate(inDate.value, targetMonth),
            card: cardName,
            merchant,
            category: inCategory.value.trim() || "その他",
            amount: window.KakeiboLogic.toSignedInt(inAmount.value),
          };
          const nextItems = [...items];
          if (isNew) nextItems.push(updated);
          else nextItems[origIndex] = updated;
          await saveAiCardItems(targetMonth, nextItems, isNew ? "明細を追加しました" : "明細を更新しました");
        });

        const btnCancel = document.createElement("button");
        btnCancel.type = "button";
        btnCancel.className = "btn btn-sm btn-outline";
        btnCancel.textContent = "取消";
        btnCancel.addEventListener("click", () => {
          editingCardItemIndex = -1;
          pendingNewCardItem = null;
          renderAiSection();
        });

        tdAct.append(btnSave, btnCancel);
        tr.appendChild(tdAct);
        tbody.appendChild(tr);
      };

      indexedList.forEach(({ item: it, origIndex }) => {
        if (origIndex === editingCardItemIndex && !hasPending) {
          appendEditableRow(it, origIndex, false);
          return;
        }
        const tr = document.createElement("tr");
        appendCell(tr, it.date || "-");
        appendCell(tr, it.merchant || "-");
        appendCell(tr, it.category || "-");
        const amt = toSignedInt(it.amount);
        appendCell(tr, formatYen(amt), `num ${amt < 0 ? "income" : "expense"}`);

        const tdAct = document.createElement("td");
        tdAct.className = "table-actions";
        const btnEdit = document.createElement("button");
        btnEdit.type = "button";
        btnEdit.className = "btn btn-sm btn-outline";
        btnEdit.textContent = "編集";
        btnEdit.addEventListener("click", () => {
          pendingNewCardItem = null;
          editingCardItemIndex = origIndex;
          renderAiSection();
        });

        const btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.className = "btn btn-sm btn-danger-outline";
        btnDel.textContent = "削除";
        btnDel.addEventListener("click", async () => {
          if (!confirm(`「${it.merchant || "この明細"}（${formatYen(amt)}）」を削除しますか？`)) return;
          const nextItems = items.filter((_, idx) => idx !== origIndex);
          await saveAiCardItems(targetMonth, nextItems, "明細を削除し、合計を再計算しました");
        });

        tdAct.append(btnEdit, btnDel);
        tr.appendChild(tdAct);
        tbody.appendChild(tr);
      });

      if (hasPending) {
        appendEditableRow(pendingNewCardItem, -1, true);
      }
    };

    renderCardTable(el.aiRakutenItemsTbody, el.aiRakutenItemsCount, "楽天カード", "楽天カード");
    renderCardTable(el.aiPaypayItemsTbody, el.aiPaypayItemsCount, "PayPayカード", "PayPayカード");

    // 楽天・PayPay以外のその他カード明細も表示（消えないようにする）
    const otherIndexed = items
      .map((it, idx) => ({ item: it, origIndex: idx }))
      .filter(({ item }) => {
        const c = window.KakeiboLogic.normalizeCardName(item.card);
        return c !== "楽天カード" && c !== "PayPayカード";
      });
    el.aiOtherCardBox.hidden = otherIndexed.length === 0;
    el.aiOtherItemsCount.textContent = `${otherIndexed.length}件`;
    el.aiOtherItemsTbody.innerHTML = "";
    otherIndexed.forEach(({ item: it, origIndex }) => {
      const tr = document.createElement("tr");
      appendCell(tr, it.date || "-");
      appendCell(tr, it.card || "その他");
      appendCell(tr, it.merchant || "-");
      appendCell(tr, it.category || "-");
      const amt = toSignedInt(it.amount);
      appendCell(tr, formatYen(amt), `num ${amt < 0 ? "income" : "expense"}`);
      const tdAct = document.createElement("td");
      tdAct.className = "table-actions";
      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "btn btn-sm btn-danger-outline";
      btnDel.textContent = "削除";
      btnDel.addEventListener("click", async () => {
        if (!confirm(`「${it.merchant || "この明細"}（${formatYen(amt)}）」を削除しますか？`)) return;
        const nextItems = items.filter((_, idx) => idx !== origIndex);
        await saveAiCardItems(targetMonth, nextItems, "明細を削除し、合計を再計算しました");
      });
      tdAct.appendChild(btnDel);
      tr.appendChild(tdAct);
      el.aiOtherItemsTbody.appendChild(tr);
    });

    const currentYm = getTodayString().slice(0, 7);
    const monthLogs = aiUsageLogs.filter((l) => (l.created_at || "").startsWith(currentYm));
    const sumTokens = monthLogs.reduce((s, l) => s + (Number(l.total_tokens) || 0), 0);
    const sumUsd = monthLogs.reduce((s, l) => s + (Number(l.estimated_usd) || 0), 0);

    el.aiLogCount.textContent = `${monthLogs.length}回`;
    el.aiLogTokens.textContent = sumTokens.toLocaleString("ja-JP");
    el.aiLogUsd.textContent = `$${sumUsd.toFixed(4)}`;
    el.aiUsageLogsTbody.innerHTML = "";

    if (aiUsageLogs.length === 0) {
      el.aiUsageLogsTbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;">まだAI実行ログはありません</td></tr>`;
      return;
    }
    aiUsageLogs.slice(0, 20).forEach((log) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${log.created_at ? new Date(log.created_at).toLocaleString("ja-JP") : "-"}</td>
        <td>${log.month || "-"}</td>
        <td>${log.model || "-"}</td>
        <td class="num">${(log.prompt_tokens || 0).toLocaleString("ja-JP")}</td>
        <td class="num">${(log.output_tokens || 0).toLocaleString("ja-JP")}</td>
        <td class="num">$${Number(log.estimated_usd || 0).toFixed(5)}</td>
      `;
      el.aiUsageLogsTbody.appendChild(tr);
    });
  };

  const compressImageFile = (file, maxSide = 1600, quality = 0.85) =>
    new Promise((resolve, reject) => {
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
          canvas.getContext("2d").drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          resolve({ mimeType: "image/jpeg", base64: dataUrl.split(",")[1] || "", dataUrl });
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });

  const handleAiImageSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    selectedAiImages = [];
    el.aiImagePreview.innerHTML = "";
    for (const file of files) {
      try {
        const comp = await compressImageFile(file);
        selectedAiImages.push(comp);
        const img = Object.assign(document.createElement("img"), { src: comp.dataUrl, className: "ai-preview-thumb", alt: file.name });
        el.aiImagePreview.appendChild(img);
        el.btnAiClearImages.hidden = false;
      } catch (err) {
        alert(`${file.name} の読み込みに失敗: ${err.message}`);
      }
    }
  };

  const clearAiImages = () => {
    selectedAiImages = [];
    el.aiImageInput.value = "";
    el.aiImagePreview.innerHTML = "";
    el.btnAiClearImages.hidden = true;
  };

  const buildDailySummary = (month) => {
    const monthDaily = dailyRecords.filter((d) => d.date.startsWith(month));
    return {
      count: monthDaily.length,
      cashTotal: monthDaily.reduce((s, d) => s + (d.cashAmount || 0), 0),
      wasteCount: monthDaily.filter((d) => d.isWasteful || (d.wasteAmount || 0) > 0).length,
      wasteTotal: monthDaily.reduce((s, d) => s + (d.wasteAmount || 0), 0),
      items: monthDaily.slice(0, 31).map((d) => ({
        date: d.date,
        cash: d.cashAmount,
        waste: d.isWasteful,
        wasteAmount: d.wasteAmount || 0,
        memo: d.memo,
      })),
    };
  };

  const handleCopyAiPrompt = async () => {
    const month = el.aiTargetMonth.value || getTodayString().slice(0, 7);
    const monthlyRecord = records.find((r) => r.month === month) || null;
    const dailySummary = buildDailySummary(month);
    const currentGoalInfo = window.KakeiboLogic.resolveCurrentMonthGoal(aiReports, month);
    const isWeekly = getSelectedAiChatScope() === "weekly";
    const customPrompt = el.aiCustomPrompt ? el.aiCustomPrompt.value.trim() : "";
    const promptText = [
      `あなたは節約と家計管理をサポートする優秀な家計アナリストです。`,
      `添付する ${month} のクレジットカード明細スクリーンショット画像と、以下の家計データを読み取り、${isWeekly ? "週次チェック（今月の目標に対する進捗確認）" : "月末振り返り"}として分析してください。`,
      ``,
      `【家計の基準予算・今月の目標】`,
      `- 想定手取り: ${formatYen(BUDGET.incomeTarget)} / 固定生活費基準: ${formatYen(BUDGET.fixedBase)} / カード通常枠: ${formatYen(BUDGET.cardLimit)}`,
      `- 現在の「今月の目標」: ${currentGoalInfo.goal || "（未設定）"}`,
      `- 対象月(${month})の月次確定データ: ${JSON.stringify(monthlyRecord)}`,
      `- 対象月(${month})の毎日記録サマリー: ${JSON.stringify(dailySummary)}`,
      ``,
      `【クレカ明細の抽出ルール】`,
      `- 楽天カード・PayPayカード・その他カード（三井住友/Olive等）を判別し、日付・利用店名・カテゴリ・金額を抽出`,
      `- キャンセル・返金・ポイント充当などは必ずマイナス値（例: -1500）で計算`,
      `- 小計・合計行は明細に含めず、請求予定額との整合性を確認`,
      isWeekly
        ? `- 最後に「今月の目標に対する現在の達成状況・週次進捗（3〜5行）」と「今月の残り期間に向けた今月の目標の見直し案（2〜3行）」を提案してください（来月の目標には統合しない）`
        : `- 最後に「今月の目標の達成度を含む振り返り（3〜5行）」と「来月の具体的な節約目標（2〜3行）」を提案してください`,
      customPrompt ? `\n【追加の指示】\n${customPrompt}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      await navigator.clipboard.writeText(promptText);
      showToast(`${month} の手動AI用プロンプトをコピーしました`);
    } catch {
      alert("クリップボードへのコピーに失敗しました。ブラウザの権限を確認してください。");
    }
  };

  const handleRunAiAnalysis = async () => {
    if (!isCloudMode || !supabaseClient) return alert("AI機能は Supabase ログイン時に利用できます（手動コピーボタンならローカルでも使えます）。");
    if (selectedAiImages.length === 0) {
      alert("読み取る明細スクリーンショットを選択してください。\n（画像なしでの振り返り・目標作成は下の「ペンしろうチャット」をご利用ください）");
      return;
    }
    const month = el.aiTargetMonth.value || getTodayString().slice(0, 7);
    const monthlyRecord = records.find((r) => r.month === month) || null;
    const dailySummary = buildDailySummary(month);
    const customPrompt = el.aiCustomPrompt ? el.aiCustomPrompt.value.trim() : "";

    el.btnRunAiAnalysis.disabled = true;
    el.aiStatusMsg.textContent = "Gemini AI が明細画像を読み取り中である...少々待つのだ！";

    try {
      const cardHint = el.aiCardType.value || "auto";
      const targets = selectedAiImages;
      let totalUsedTokens = 0;

      for (let i = 0; i < targets.length; i++) {
        if (targets.length > 1) el.aiStatusMsg.textContent = `Gemini AI が明細を読み取り中（${i + 1} / ${targets.length} 枚目）...`;
        const img = targets[i];
        const { data, error } = await supabaseClient.functions.invoke("analyze-kakeibo", {
          body: {
            mode: "ocr",
            month,
            cardHint,
            append: i > 0,
            customPrompt,
            images: [{ mimeType: img.mimeType, base64: img.base64 }],
            monthlyRecord,
            dailySummary,
          },
        });
        if (error) throw new Error(`${targets.length > 1 ? `${i + 1}枚目でエラー: ` : ""}${await extractEdgeError(error)}`);
        if (data?.error) throw new Error(`${targets.length > 1 ? `${i + 1}枚目でエラー: ` : ""}${data.error}`);
        totalUsedTokens += data.usage?.total_tokens || 0;
      }

      // 重複明細の排除と符号付き合計の再計算
      const { data: latestRep } = await supabaseClient
        .from("ai_reports")
        .select("*")
        .eq("user_id", currentUser.id)
        .eq("month", month)
        .maybeSingle();

      if (latestRep && Array.isArray(latestRep.card_items) && latestRep.card_items.length > 0) {
        const deduped = window.KakeiboLogic.dedupeCardItems(latestRep.card_items, month);
        const { rakutenTotal, paypayTotal } = window.KakeiboLogic.calcCardTotals(deduped);
        const hasRakuten = deduped.some((it) => it.card === "楽天カード");
        const hasPaypay = deduped.some((it) => it.card === "PayPayカード");
        await supabaseClient
          .from("ai_reports")
          .update({
            card_items: deduped,
            rakuten_total: hasRakuten ? rakutenTotal : latestRep.rakuten_total,
            paypay_total: hasPaypay ? paypayTotal : latestRep.paypay_total,
            updated_at: new Date().toISOString(),
          })
          .eq("id", latestRep.id);
      }

      await loadCloudData();
      renderAll();
      clearAiImages();
      el.aiStatusMsg.textContent = `明細の読み取り完了！（合計 ${totalUsedTokens.toLocaleString("ja-JP")} トークン使用）`;
      showToast(`${month} のカード明細を保存しました`);
    } catch (err) {
      el.aiStatusMsg.textContent = `エラー: ${err.message}`;
      alert(`明細の読み取りに失敗しました: ${err.message}`);
    } finally {
      el.btnRunAiAnalysis.disabled = false;
    }
  };

  // ========================================================================
  // ペンしろうとの振り返りチャット（作戦会議＆確定保存）
  // ========================================================================
  const getPrevMonthString = (ym) => {
    const [y, m] = ym.split("-").map(Number);
    if (!y || !m) return "";
    const d = new Date(y, m - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };

  const getSelectedAiChatScope = () => {
    const checked = document.querySelector('input[name="ai-chat-scope"]:checked');
    return checked?.value === "weekly" ? "weekly" : "monthly";
  };

  const setAiChatScope = (scope) => {
    const targetVal = scope === "weekly" ? "weekly" : "monthly";
    document.querySelectorAll('input[name="ai-chat-scope"]').forEach((rad) => {
      rad.checked = rad.value === targetVal;
    });
    updateAiChatModeUI();
  };

  const updateAiChatModeUI = () => {
    const isWeekly = getSelectedAiChatScope() === "weekly";
    if (el.aiChatModeDesc) {
      el.aiChatModeDesc.textContent = isWeekly
        ? "今月の目標に対する現在の達成状況・週次ペース（クレカ変動・手元現金・無駄遣い）をペンしろうと一緒に見直し、今月の目標と週次メモを更新します（来月の目標には統合されません）。"
        : "今月の目標の達成度と1ヶ月の実績（収支・カード明細・無駄遣い・来月の特別支出予定）を振り返り、今月の総括と来月の節約目標を確定します。";
    }
    if (el.btnAiChatStart) {
      el.btnAiChatStart.textContent = isWeekly ? "🐧 週次チェックを始める" : "🐧 月末振り返りを始める";
    }
    if (el.btnAiChatFinalize) {
      el.btnAiChatFinalize.textContent = isWeekly
        ? "✍️ この内容で週次状況＆今月の目標を更新する"
        : "✍️ この内容で月末振り返り＆来月の目標を確定する";
    }
    if (el.aiChatInput) {
      el.aiChatInput.placeholder = isWeekly
        ? "ペンしろうの質問に答える（例：〇〇は仕事用で必要だった、今月残りはコンビニ週2回までに抑える等）"
        : "ペンしろうの質問に答える（例：〇〇は仕事用で必要だった、来月はコンビニ減らす等）";
    }
    if (aiChatMessages.length === 0 && el.aiChatMessages) {
      el.aiChatMessages.innerHTML = isWeekly
        ? `<div class="ai-chat-empty">「週次チェックを始める」を押すと、ペンしろうが今月の目標と週次進捗をチェックして質問するでござる！</div>`
        : `<div class="ai-chat-empty">「月末振り返りを始める」を押すと、ペンしろうが今月の家計と目標達成度をチェックして質問するでござる！</div>`;
    }
  };

  const buildAiContext = (month, chatScope = getSelectedAiChatScope()) => {
    const monthlyRecord = records.find((r) => r.month === month) || null;
    const prevMonth = getPrevMonthString(month);
    const prevMonthlyRecord = prevMonth ? records.find((r) => r.month === prevMonth) || null : null;
    const dailySummary = buildDailySummary(month);
    const report = aiReports.find((r) => r.month === month) || null;
    const cardItems = Array.isArray(report?.card_items) ? report.card_items : [];
    const currentMonthGoal = window.KakeiboLogic.resolveCurrentMonthGoal(aiReports, month);
    const weeklyDaily = window.KakeiboLogic.summarizeWeeklyDaily(dailyRecords, month);
    const weeklyCard = window.KakeiboLogic.summarizeWeeklyCard(cardItems, fixedCostMasters, month);
    const cardBreakdown = window.KakeiboLogic.calcCardFixedVsVariable(cardItems, fixedCostMasters);
    const today = getTodayString();
    const [yNum, mNum] = String(month || "").split("-").map(Number);
    const totalDays = yNum && mNum ? new Date(yNum, mNum, 0).getDate() : 30;
    const isCurrentMonth = today.slice(0, 7) === month;
    const elapsedDays = isCurrentMonth ? Math.min(totalDays, Math.max(1, parseInt(today.slice(8, 10), 10) || 1)) : totalDays;
    const remainingDays = Math.max(0, totalDays - elapsedDays);

    const upcomingSpecialEvents = specialEvents
      .filter((ev) => ev.target_month >= month)
      .slice(0, 10)
      .map((ev) => ({ month: ev.target_month, title: ev.title, amount: ev.estimated_amount ?? ev.amount ?? 0 }));

    return {
      month,
      chatScope,
      today,
      monthProgress: {
        isCurrentMonth,
        totalDays,
        elapsedDays,
        remainingDays,
        elapsedPercent: Math.round((elapsedDays / totalDays) * 100),
      },
      currentMonthGoal,
      nextMonthGoal: String(report?.next_month_goal || "").trim(),
      previousSummary: String(report?.analysis_summary || "").trim(),
      monthlyRecord,
      prevMonthlyRecord,
      dailySummary,
      weeklyDaily,
      weeklyCard,
      cardBudgetStatus: {
        cardLimit: BUDGET.cardLimit,
        variableTotal: cardBreakdown.variableTotal,
        fixedTotal: cardBreakdown.fixedTotal,
        remaining: BUDGET.cardLimit - cardBreakdown.variableTotal,
      },
      cardTotals: {
        rakuten: report?.rakuten_total || 0,
        paypay: report?.paypay_total || 0,
      },
      cardItems,
      fixedCostMasters,
      fixedCostSummary: window.KakeiboLogic.summarizeFixedCostMasters(fixedCostMasters),
      accountRules: window.KakeiboLogic.ACCOUNT_RULES,
      wealthConstitution: window.KakeiboLogic.WEALTH_CONSTITUTION,
      wealthMetrics: window.KakeiboLogic.calcWealthMetrics(records.length > 0 ? records[records.length - 1] : null),
      upcomingSpecialEvents,
    };
  };

  const renderAiChat = () => {
    const hasStarted = aiChatMessages.length > 0;
    el.aiChatInput.disabled = !hasStarted;
    el.btnAiChatSend.disabled = !hasStarted;
    el.btnAiChatFinalize.disabled = !hasStarted;
    el.btnAiChatStart.hidden = hasStarted;
    updateAiChatModeUI();

    if (!hasStarted) {
      return;
    }

    el.aiChatMessages.innerHTML = "";
    aiChatMessages.forEach((msg) => {
      const row = document.createElement("div");
      row.className = `ai-chat-bubble-row ${msg.role}`;

      if (msg.role === "model") {
        const avatar = document.createElement("div");
        avatar.className = "ai-chat-avatar";
        avatar.textContent = "🐧";
        row.appendChild(avatar);
      }

      const wrap = document.createElement("div");
      if (msg.role === "model") {
        const name = document.createElement("div");
        name.className = "ai-chat-name";
        name.textContent = "ペンしろう（侍見習い）";
        wrap.appendChild(name);
      }

      const bubble = document.createElement("div");
      bubble.className = "ai-chat-bubble";
      bubble.textContent = msg.text;
      wrap.appendChild(bubble);
      row.appendChild(wrap);
      el.aiChatMessages.appendChild(row);
    });
    el.aiChatMessages.scrollTop = el.aiChatMessages.scrollHeight;
  };

  const resetAiChat = () => {
    aiChatMessages = [];
    aiChatMonth = el.aiTargetMonth.value || getTodayString().slice(0, 7);
    el.aiChatInput.value = "";
    el.aiChatStatus.textContent = "";
    renderAiChat();
  };

  const setAiChatBusy = (busy, statusText = "") => {
    el.btnAiChatStart.disabled = busy;
    el.btnAiChatSend.disabled = busy || aiChatMessages.length === 0;
    el.btnAiChatFinalize.disabled = busy || aiChatMessages.length === 0;
    el.aiChatInput.disabled = busy || aiChatMessages.length === 0;
    el.btnAiChatReset.disabled = busy;
    el.aiChatStatus.textContent = statusText;
  };

  const handleStartAiChat = async () => {
    if (!isCloudMode || !supabaseClient) return alert("AI機能は Supabase ログイン時に利用できます。");
    const month = el.aiTargetMonth.value || getTodayString().slice(0, 7);
    const chatScope = getSelectedAiChatScope();
    aiChatMonth = month;
    aiChatMessages = [];
    setAiChatBusy(
      true,
      chatScope === "weekly"
        ? "ペンしろうが今月の目標と週次進捗を読み込み中である...少々待つのだ！"
        : "ペンしろうが家計簿を読み込み中である...少々待つのだ！"
    );

    try {
      const context = buildAiContext(month, chatScope);
      const customPrompt = el.aiCustomPrompt ? el.aiCustomPrompt.value.trim() : "";
      const { data, error } = await supabaseClient.functions.invoke("analyze-kakeibo", {
        body: { mode: "chat", chatScope, month, messages: [], context, customPrompt },
      });
      if (error) throw new Error(await extractEdgeError(error));
      if (data?.error) throw new Error(data.error);

      aiChatMessages.push({ role: "model", text: data.reply || "むむっ、返答が空でござる…" });
      renderAiChat();
      await loadCloudData();
      renderAiSection();
      setAiChatBusy(false, `ペンしろうが質問をくれたでござる！（${(data.usage?.total_tokens || 0).toLocaleString("ja-JP")} トークン）`);
      el.aiChatInput.focus();
    } catch (err) {
      renderAiChat();
      setAiChatBusy(false, `エラー: ${err.message}`);
      alert(`チャット開始に失敗しました: ${err.message}`);
    }
  };

  const handleSendAiChat = async () => {
    if (!isCloudMode || !supabaseClient) return alert("AI機能は Supabase ログイン時に利用できます。");
    const text = el.aiChatInput.value.trim();
    if (!text) return;

    const month = aiChatMonth || el.aiTargetMonth.value || getTodayString().slice(0, 7);
    const chatScope = getSelectedAiChatScope();
    aiChatMessages.push({ role: "user", text });
    el.aiChatInput.value = "";
    renderAiChat();
    setAiChatBusy(true, "ペンしろうが考え中である...");

    try {
      const context = buildAiContext(month, chatScope);
      const customPrompt = el.aiCustomPrompt ? el.aiCustomPrompt.value.trim() : "";
      const { data, error } = await supabaseClient.functions.invoke("analyze-kakeibo", {
        body: { mode: "chat", chatScope, month, messages: aiChatMessages, context, customPrompt },
      });
      if (error) throw new Error(await extractEdgeError(error));
      if (data?.error) throw new Error(data.error);

      aiChatMessages.push({ role: "model", text: data.reply || "むむっ、返答が空でござる…" });
      renderAiChat();
      await loadCloudData();
      renderAiSection();
      setAiChatBusy(false, `回答を受け取ったでござる（${(data.usage?.total_tokens || 0).toLocaleString("ja-JP")} トークン）`);
      el.aiChatInput.focus();
    } catch (err) {
      setAiChatBusy(false, `エラー: ${err.message}`);
      alert(`送信に失敗しました: ${err.message}`);
    }
  };

  const handleFinalizeAiChat = async () => {
    if (!isCloudMode || !supabaseClient) return alert("AI機能は Supabase ログイン時に利用できます。");
    const month = aiChatMonth || el.aiTargetMonth.value || getTodayString().slice(0, 7);
    const chatScope = getSelectedAiChatScope();
    const isWeekly = chatScope === "weekly";
    setAiChatBusy(
      true,
      isWeekly
        ? "ペンしろうが週次状況と今月の目標を清書中でござる..."
        : "ペンしろうが最終まとめと来月の目標を清書中でござる..."
    );

    try {
      const context = buildAiContext(month, chatScope);
      const customPrompt = el.aiCustomPrompt ? el.aiCustomPrompt.value.trim() : "";
      const { data, error } = await supabaseClient.functions.invoke("analyze-kakeibo", {
        body: { mode: "finalize", chatScope, month, messages: aiChatMessages, context, customPrompt },
      });
      if (error) throw new Error(await extractEdgeError(error));
      if (data?.error) throw new Error(data.error);

      if (isWeekly && data?.result?.current_month_goal) {
        const missingCol = Boolean(data.currentGoalColumnMissing);
        if (missingCol) dbMissingCurrentGoalColumn = true;
        writeLocalCurrentMonthGoal(month, String(data.result.current_month_goal), missingCol);
      }

      await loadCloudData();
      renderAll();
      const tokenText = (data.usage?.total_tokens || 0).toLocaleString("ja-JP");
      if (isWeekly) {
        setAiChatBusy(false, `週次状況と今月の目標を更新したでござる！（来月の目標はそのまま保持・${tokenText} トークン）`);
        showToast(
          data?.currentGoalColumnMissing
            ? `${month} の今月の目標を更新しました（ブラウザ内一時保存中・他端末同期は supabase_v5_setup.sql を実行してください）`
            : `${month} の週次状況と今月の目標を更新しました`
        );
      } else {
        setAiChatBusy(false, `月末振り返りと来月の目標を保存したでござる！（${tokenText} トークン）`);
        showToast(`${month} の月末振り返りと来月の目標を保存しました`);
      }
    } catch (err) {
      setAiChatBusy(false, `エラー: ${err.message}`);
      alert(`確定保存に失敗しました: ${err.message}`);
    }
  };

  // ========================================================================
  // 年払い・特別支出予定メモ（プラン⑤）
  // ========================================================================
  const renderSpecialEvents = () => {
    el.specialEventsCount.textContent = `${specialEvents.length}件`;
    el.specialEventsTbody.innerHTML = "";
    if (specialEvents.length === 0) {
      el.specialEventsTbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#64748b;">予定はまだありません</td></tr>`;
      return;
    }
    specialEvents.forEach((ev) => {
      const tr = document.createElement("tr");
      appendCell(tr, ev.target_month).innerHTML = `<strong>${ev.target_month}</strong>`;
      appendCell(tr, ev.title);
      appendCell(tr, formatYen(ev.estimated_amount), "num expense");
      const actTd = document.createElement("td");
      const delBtn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-sm btn-danger-outline", textContent: "削除" });
      delBtn.onclick = async () => {
        if (isCloudMode && !String(ev.id).startsWith("local-")) {
          await supabaseClient.from("special_events").delete().eq("id", ev.id);
        }
        specialEvents = specialEvents.filter((x) => x.id !== ev.id);
        saveLocalData();
        renderSpecialEvents();
        showToast("予定を削除しました");
      };
      actTd.appendChild(delBtn);
      tr.appendChild(actTd);
      el.specialEventsTbody.appendChild(tr);
    });
  };

  const handleSpecialEventSubmit = async (e) => {
    e.preventDefault();
    const target_month = el.eventMonth.value;
    const title = el.eventTitle.value.trim();
    const estimated_amount = toNonNegativeInt(el.eventAmount.value);
    if (!target_month || !title) return;

    let item = { id: generateId(), target_month, title, estimated_amount };
    if (isCloudMode) {
      const { data, error } = await supabaseClient
        .from("special_events")
        .insert({ user_id: currentUser.id, target_month, title, estimated_amount })
        .select()
        .single();
      if (!error && data) item = data;
    }
    specialEvents.push(item);
    saveLocalData();
    el.eventTitle.value = "";
    el.eventAmount.value = 0;
    renderSpecialEvents();
    showToast("年払い予定を追加しました");
  };

  // ========================================================================
  // 固定費・予算マスタ（AI分析連携）
  // ========================================================================
  const resetFixedMasterForm = () => {
    el.fixedMasterEditId.value = "";
    el.fixedMasterGroup.value = "基本生活費・固定費";
    el.fixedMasterName.value = "";
    el.fixedMasterAmount.value = 0;
    el.fixedMasterPayment.value = "";
    el.fixedMasterMemo.value = "";
    el.btnFixedMasterSave.textContent = "マスタを保存する";
    el.btnFixedMasterCancel.hidden = true;
  };

  const renderFixedMasters = () => {
    const summary = window.KakeiboLogic.summarizeFixedCostMasters(fixedCostMasters);
    el.fixedMastersCount.textContent = `${fixedCostMasters.length}件`;
    el.masterSumFixed.textContent = formatYen(summary.fixedBaseTotal);
    el.masterSumCard.textContent = formatYen(summary.cardBudgetTotal);
    el.masterSumMonthly.textContent = formatYen(summary.monthlyBaselineTotal);
    el.masterSumAnnual.textContent = formatYen(summary.annualSpotTotal);

    el.fixedMastersTbody.innerHTML = "";
    if (fixedCostMasters.length === 0) {
      el.fixedMastersTbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;">固定費マスタはまだありません</td></tr>`;
      return;
    }

    fixedCostMasters.forEach((m) => {
      const tr = document.createElement("tr");
      appendCell(tr, m.categoryGroup || "-");
      appendCell(tr, m.name || "-").innerHTML = `<strong>${m.name || "-"}</strong>`;
      appendCell(tr, formatYen(toNonNegativeInt(m.budgetAmount)), "num expense");
      appendCell(tr, m.paymentMethod || "-");
      appendCell(tr, m.memo || "-", "memo-cell");

      const actTd = document.createElement("td");
      const wrap = document.createElement("div");
      wrap.className = "action-btns";

      const editBtn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-sm btn-outline", textContent: "編集" });
      editBtn.onclick = () => {
        el.fixedMasterEditId.value = m.id;
        el.fixedMasterGroup.value = m.categoryGroup || "基本生活費・固定費";
        el.fixedMasterName.value = m.name || "";
        el.fixedMasterAmount.value = toNonNegativeInt(m.budgetAmount);
        el.fixedMasterPayment.value = m.paymentMethod || "";
        el.fixedMasterMemo.value = m.memo || "";
        el.btnFixedMasterSave.textContent = "変更を上書き保存";
        el.btnFixedMasterCancel.hidden = false;
        el.fixedMasterName.focus();
      };

      const delBtn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-sm btn-danger-outline", textContent: "削除" });
      delBtn.onclick = async () => {
        if (!confirm(`「${m.name}」を固定費マスタから削除しますか？`)) return;
        if (isCloudMode && !String(m.id).startsWith("local-") && !String(m.id).startsWith("preset-")) {
          await supabaseClient.from("fixed_cost_masters").delete().eq("id", m.id);
        }
        fixedCostMasters = fixedCostMasters.filter((x) => x.id !== m.id);
        saveLocalData();
        renderFixedMasters();
        showToast("固定費マスタを削除しました");
      };

      wrap.append(editBtn, delBtn);
      actTd.appendChild(wrap);
      tr.appendChild(actTd);
      el.fixedMastersTbody.appendChild(tr);
    });
  };

  const handleFixedMasterSubmit = async (e) => {
    e.preventDefault();
    const editId = el.fixedMasterEditId.value;
    const categoryGroup = el.fixedMasterGroup.value;
    const name = el.fixedMasterName.value.trim();
    const budgetAmount = toNonNegativeInt(el.fixedMasterAmount.value);
    const paymentMethod = el.fixedMasterPayment.value.trim();
    const memo = el.fixedMasterMemo.value.trim();
    const cycle = categoryGroup === "別枠（スポット年払い）" ? "年1回" : "毎月";
    if (!name) return;

    const existing = editId ? fixedCostMasters.find((x) => x.id === editId) : null;
    const sortOrder = existing ? existing.sortOrder : fixedCostMasters.length + 1;
    let savedItem = {
      id: editId || generateId(),
      categoryGroup,
      name,
      budgetAmount,
      cycle,
      paymentMethod,
      memo,
      sortOrder,
    };

    if (isCloudMode) {
      const dbRow = fixedMasterToDbRow(savedItem);
      if (editId && !String(editId).startsWith("local-") && !String(editId).startsWith("preset-")) {
        const { data, error } = await supabaseClient
          .from("fixed_cost_masters")
          .update(dbRow)
          .eq("id", editId)
          .select()
          .single();
        if (!error && data) savedItem = dbRowToFixedMaster(data);
      } else {
        const { data, error } = await supabaseClient
          .from("fixed_cost_masters")
          .insert(dbRow)
          .select()
          .single();
        if (!error && data) savedItem = dbRowToFixedMaster(data);
      }
    }

    const idx = fixedCostMasters.findIndex((x) => x.id === editId);
    if (idx >= 0) fixedCostMasters[idx] = savedItem;
    else fixedCostMasters.push(savedItem);
    saveLocalData();
    resetFixedMasterForm();
    renderFixedMasters();
    showToast(editId ? "固定費マスタを更新しました" : "固定費マスタを追加しました");
  };

  const handleResetFixedMasters = async () => {
    if (!confirm("固定費マスタを初期ルール（9項目）に復元しますか？")) return;
    const presets = getDefaultFixedMasters();
    if (isCloudMode) {
      await supabaseClient.from("fixed_cost_masters").delete().eq("user_id", currentUser.id);
      const { data, error } = await supabaseClient
        .from("fixed_cost_masters")
        .insert(presets.map(fixedMasterToDbRow))
        .select();
      fixedCostMasters = !error && Array.isArray(data) ? data.map(dbRowToFixedMaster) : presets;
    } else {
      fixedCostMasters = presets;
    }
    saveLocalData();
    resetFixedMasterForm();
    renderFixedMasters();
    showToast("固定費マスタを初期ルールに復元しました");
  };

  // ========================================================================
  // バックアップ・復元・認証・初期化
  // ========================================================================
  const renderAll = () => {
    renderDashboard();
    renderDailySection();
    renderMonthlyList();
    renderAiSection();
    renderFixedMasters();
    renderSpecialEvents();
    renderEntryDailyHint();
  };

  const handleExportJson = () => {
    const payload = { app: "kakeibo-app", version: 4, exportedAt: new Date().toISOString(), records, dailyRecords, aiReports, specialEvents, fixedCostMasters };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `kakeibo-backup-${getTodayString().replace(/-/g, "")}.json` });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("JSONバックアップをダウンロードしました");
  };

  const handleImportJson = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const importedMonthly = Array.isArray(parsed) ? parsed : Array.isArray(parsed.records) ? parsed.records : null;
        if (!importedMonthly || !importedMonthly.every((r) => r && /^\d{4}-\d{2}$/.test(r.month))) {
          throw new Error("不正なJSON形式です");
        }
        const importedDaily = Array.isArray(parsed.dailyRecords) ? parsed.dailyRecords : [];
        if (!confirm(`月次 ${importedMonthly.length}件・日次 ${importedDaily.length}件を復元します（現在データは上書きされます）。よろしいですか？`)) return;

        if (isCloudMode) {
          await supabaseClient.from("monthly_records").delete().eq("user_id", currentUser.id);
          await supabaseClient.from("daily_records").delete().eq("user_id", currentUser.id);
          if (importedMonthly.length) {
            let includeNisa = true;
            let includeSpotMemo = true;
            let includeWealthV6 = true;
            let error = null;
            for (let attempt = 0; attempt < 4; attempt += 1) {
              const res = await supabaseClient
                .from("monthly_records")
                .insert(importedMonthly.map((r) => monthlyToDbRow(r, includeNisa, includeSpotMemo, includeWealthV6)));
              error = res.error;
              if (!error) break;
              const next = window.KakeiboLogic.resolveMonthlyWealthUpsertFallback(error.message, {
                includeNisa,
                includeSpotMemo,
                includeWealthV6,
              });
              if (!next.shouldRetry) break;
              includeNisa = next.includeNisa;
              includeSpotMemo = next.includeSpotMemo;
              includeWealthV6 = next.includeWealthV6;
            }
            if (error) throw new Error(error.message);
            importedMonthly.forEach((r) => {
              writeLocalSpotMemo(r.month, r.expense?.spotMemo || "");
              writeLocalNisaBalance(r.month, r.balances?.nisaPrincipal ?? 0, r.balances?.nisaBalance ?? 0, !includeNisa);
              writeLocalWealthV6(r.month, r.balances?.stockBalance ?? 0, r.balances?.scholarshipDebt ?? 0, !includeWealthV6);
            });
          }
          if (importedDaily.length) {
            const rows = importedDaily.map((d) => ({
              user_id: currentUser.id,
              date: d.date,
              cash_amount: toNonNegativeInt(d.cashAmount),
              is_wasteful: Boolean(d.isWasteful),
              waste_amount: toNonNegativeInt(d.wasteAmount),
              memo: d.memo || "",
              updated_at: d.updatedAt || new Date().toISOString(),
            }));
            let { error } = await supabaseClient.from("daily_records").insert(rows);
            if (error && error.message.includes("waste_amount")) {
              const baseRows = rows.map(({ waste_amount, ...rest }) => rest);
              const fb = await supabaseClient.from("daily_records").insert(baseRows);
              error = fb.error;
            }
            if (error) throw new Error(error.message);
          }
          await loadCloudData();
        } else {
          records = importedMonthly;
          dailyRecords = importedDaily.map((d) => ({ ...d, id: d.id || generateId(), wasteAmount: toNonNegativeInt(d.wasteAmount) }));
          if (Array.isArray(parsed.aiReports)) aiReports = parsed.aiReports;
          if (Array.isArray(parsed.specialEvents)) specialEvents = parsed.specialEvents;
          if (Array.isArray(parsed.fixedCostMasters)) fixedCostMasters = parsed.fixedCostMasters;
          saveLocalData();
        }
        renderAll();
        showToast("データを復元しました");
      } catch (err) {
        alert(`復元に失敗しました: ${err.message}`);
      } finally {
        el.inputImportJson.value = "";
      }
    };
    reader.readAsText(file);
  };

  const handleRestoreSample = async () => {
    if (!confirm("現在のデータを消去し、初期サンプルデータ（2026-11）のみに戻しますか？")) return;
    const sample = JSON.parse(JSON.stringify(SAMPLE_RECORDS));
    if (isCloudMode) {
      await supabaseClient.from("monthly_records").delete().eq("user_id", currentUser.id);
      await supabaseClient.from("daily_records").delete().eq("user_id", currentUser.id);
      const { error } = await supabaseClient.from("monthly_records").insert(sample.map((r) => monthlyToDbRow(r, false, false, false)));
      if (error) return alert(`リセットに失敗しました: ${error.message}`);
      await loadCloudData();
    } else {
      records = sample;
      dailyRecords = [];
      saveLocalData();
    }
    renderAll();
    resetForm();
    resetDailyForm();
    showToast("サンプルデータにリセットしました");
  };

  const enterAuthenticatedApp = async () => {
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
  };

  const init = async () => {
    const cfg = window.KAKEIBO_CONFIG || {};
    isCloudMode = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) && typeof window.supabase !== "undefined";
    el.storageModeBadge.textContent = isCloudMode ? "☁️ クラウドDB同期中" : "🔒 ローカル保存のみ";
    el.storageModeBadge.classList.toggle("cloud", isCloudMode);
    el.backupStorageDesc.textContent = isCloudMode
      ? "現在 Supabase（クラウドDB）と自動同期中です。JSONバックアップ保存・復元も可能です。"
      : "入力データはブラウザ内（localStorage）にのみ保存されます。定期的なJSONバックアップをおすすめします。";

    const savedPrompt = localStorage.getItem(STORAGE_KEYS.customPrompt);
    if (savedPrompt && el.aiCustomPrompt) {
      el.aiCustomPrompt.value = savedPrompt;
    }

    const currentYm = getTodayString().slice(0, 7);
    el.dailyFilterMonth.value = currentYm;
    el.aiTargetMonth.value = currentYm;
    el.eventMonth.value = currentYm;
    setAiChatScope(window.KakeiboLogic.resolveDefaultChatScope(currentYm, getTodayString()));

    el.tabBtns.forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
    if (el.btnCockpitWeeklyReview) {
      el.btnCockpitWeeklyReview.addEventListener("click", () => {
        const nowYm = getTodayString().slice(0, 7);
        el.aiTargetMonth.value = nowYm;
        editingCardItemIndex = -1;
        pendingNewCardItem = null;
        setAiChatScope("weekly");
        switchTab("ai");
        renderAiSection();
        resetAiChat();
        if (el.aiChatCard) {
          el.aiChatCard.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }
    el.analysisYear.addEventListener("change", renderDashboard);
    el.analysisMonth.addEventListener("change", renderBudgetAndDonuts);
    el.btnCloseDrilldown.addEventListener("click", () => {
      el.categoryDrilldownBox.hidden = true;
    });
    el.dailyFilterMonth.addEventListener("change", renderDailySection);
    el.dailyFilterWasteOnly.addEventListener("change", renderDailySection);
    el.inputMonth.addEventListener("change", renderEntryDailyHint);
    el.aiTargetMonth.addEventListener("change", () => {
      editingCardItemIndex = -1;
      pendingNewCardItem = null;
      setAiChatScope(window.KakeiboLogic.resolveDefaultChatScope(el.aiTargetMonth.value, getTodayString()));
      renderAiSection();
      resetAiChat();
    });

    [el.inSalary, el.inTransport, el.inOther, el.outHousehold, el.outScholarship, el.outRakuten, el.outPaypay, el.outSpot, el.balSmbc, el.balResona, el.balRakuten, el.balNisa, el.balStock].forEach(
      (i) => { if (i) i.addEventListener("input", updateLiveSummary); }
    );

    el.form.addEventListener("submit", handleFormSubmit);
    el.btnCopyPrevMonth.addEventListener("click", handleCopyPrevMonth);
    el.btnCopyFixedMasters.addEventListener("click", copyFixedMastersToForm);
    el.btnResetForm.addEventListener("click", resetForm);
    el.dailyForm.addEventListener("submit", handleDailySubmit);
    el.btnDailyNomoney.addEventListener("click", handleDailyNoMoney);
    el.btnDailyReset.addEventListener("click", () => resetDailyForm());
    document.querySelectorAll('input[name="daily-waste"]').forEach((rad) => {
      rad.addEventListener("change", () => {
        if (rad.value === "true" && rad.checked && toNonNegativeInt(el.dailyWasteAmount.value) === 0) {
          el.dailyWasteAmount.focus();
        } else if (rad.value === "false" && rad.checked) {
          el.dailyWasteAmount.value = 0;
        }
      });
    });
    el.fixedMasterForm.addEventListener("submit", handleFixedMasterSubmit);
    el.btnFixedMasterCancel.addEventListener("click", resetFixedMasterForm);
    el.btnResetFixedMasters.addEventListener("click", handleResetFixedMasters);
    el.specialEventForm.addEventListener("submit", handleSpecialEventSubmit);

    el.aiCustomPrompt.addEventListener("input", () => {
      localStorage.setItem(STORAGE_KEYS.customPrompt, el.aiCustomPrompt.value);
    });
    el.aiPromptPresets.addEventListener("click", (e) => {
      const btn = e.target.closest(".preset-btn");
      if (!btn) return;
      const text = AI_PROMPT_PRESETS[btn.dataset.preset];
      if (!text) return;
      const cur = el.aiCustomPrompt.value.trim();
      if (!cur.includes(text)) {
        el.aiCustomPrompt.value = cur ? `${cur}\n${text}` : text;
        localStorage.setItem(STORAGE_KEYS.customPrompt, el.aiCustomPrompt.value);
      }
      showToast("AI指示プリセットを追加しました");
    });
    el.btnCopyAiPrompt.addEventListener("click", handleCopyAiPrompt);

    el.btnAiSelectImages.addEventListener("click", () => el.aiImageInput.click());
    el.aiImageInput.addEventListener("change", handleAiImageSelect);
    el.btnAiClearImages.addEventListener("click", clearAiImages);
    el.btnRunAiAnalysis.addEventListener("click", handleRunAiAnalysis);
    const startAddCardItem = (cardName) => {
      const month = el.aiTargetMonth.value || currentYm;
      editingCardItemIndex = -1;
      pendingNewCardItem = { month, card: cardName, date: `${month}-01`, merchant: "", category: "その他", amount: 0 };
      renderAiSection();
    };
    el.btnAddRakutenItem.addEventListener("click", () => startAddCardItem("楽天カード"));
    el.btnAddPaypayItem.addEventListener("click", () => startAddCardItem("PayPayカード"));
    const clearCardItems = async (cardName) => {
      const month = el.aiTargetMonth.value || currentYm;
      const report = aiReports.find((r) => r.month === month);
      const items = Array.isArray(report?.card_items) ? report.card_items : [];
      const targetCount = items.filter((it) => window.KakeiboLogic.normalizeCardName(it.card) === cardName).length;
      if (targetCount === 0) return showToast(`${month} の${cardName}明細はありません`);
      if (!confirm(`${month} の${cardName}明細（${targetCount}件）をすべて削除しますか？\n（もう片方のカード明細・振り返り・目標は残ります）`)) return;
      const nextItems = items.filter((it) => window.KakeiboLogic.normalizeCardName(it.card) !== cardName);
      await saveAiCardItems(month, nextItems, `${month} の${cardName}明細をすべて削除しました`);
    };
    el.btnClearRakutenItems.addEventListener("click", () => clearCardItems("楽天カード"));
    el.btnClearPaypayItems.addEventListener("click", () => clearCardItems("PayPayカード"));
    document.querySelectorAll('input[name="ai-chat-scope"]').forEach((rad) => {
      rad.addEventListener("change", () => {
        if (aiChatMessages.length > 0) {
          resetAiChat();
        } else {
          updateAiChatModeUI();
        }
      });
    });
    el.btnAiChatStart.addEventListener("click", handleStartAiChat);
    el.btnAiChatSend.addEventListener("click", handleSendAiChat);
    el.btnAiChatFinalize.addEventListener("click", handleFinalizeAiChat);
    el.btnAiChatReset.addEventListener("click", resetAiChat);
    el.aiChatInput.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !el.btnAiChatSend.disabled) {
        e.preventDefault();
        handleSendAiChat();
      }
    });
    el.btnSaveAiReport.addEventListener("click", async () => {
      const month = el.aiTargetMonth.value || currentYm;
      const existing = aiReports.find((r) => r.month === month);
      const reportObj = {
        month,
        rakuten_total: existing?.rakuten_total || 0,
        paypay_total: existing?.paypay_total || 0,
        card_items: existing?.card_items || [],
        analysis_summary: el.aiAnalysisSummary.value.trim(),
        current_month_goal: el.aiCurrentGoal ? el.aiCurrentGoal.value.trim() : (existing?.current_month_goal || ""),
        next_month_goal: el.aiNextGoal.value.trim(),
        updated_at: new Date().toISOString(),
      };
      let savedWithCurrentGoal = true;
      if (isCloudMode) {
        const { error, includeCurrentGoal } = await upsertAiReportCloudSafe(reportObj);
        if (error) return alert(`保存に失敗しました: ${error.message}`);
        savedWithCurrentGoal = includeCurrentGoal;
        await loadCloudData();
      } else {
        const idx = aiReports.findIndex((r) => r.month === month);
        if (idx >= 0) aiReports[idx] = reportObj;
        else aiReports.push(reportObj);
        saveLocalData();
      }
      renderAll();
      if (isCloudMode && !savedWithCurrentGoal) {
        showToast(`${month} の振り返り・目標を保存しました（今月の目標はブラウザ内一時保存中・他端末同期は supabase_v5_setup.sql を実行してください）`);
      } else {
        showToast(`${month} の振り返り・目標を保存しました`);
      }
    });

    const applyCardTotalsToEntry = (useNextMonth = false) => {
      const baseMonth = el.aiTargetMonth.value || currentYm;
      const targetMonth = useNextMonth ? window.KakeiboLogic.getNextMonthString(baseMonth) : baseMonth;
      const report = aiReports.find((r) => r.month === baseMonth);
      if (!report || !targetMonth) return;
      if (records.some((r) => r.month === targetMonth)) editRecord(targetMonth);
      else {
        resetForm();
        el.inputMonth.value = targetMonth;
      }
      if (report.rakuten_total > 0) el.outRakuten.value = report.rakuten_total;
      if (report.paypay_total > 0) el.outPaypay.value = report.paypay_total;
      updateLiveSummary();
      switchTab("entry");
      showToast(`${baseMonth} のカード合計を ${targetMonth}（${useNextMonth ? "翌月引落" : "同月"}）の月次入力へ反映しました`);
    };
    el.btnApplyCardTotals.addEventListener("click", () => applyCardTotalsToEntry(false));
    if (el.btnApplyCardTotalsNext) {
      el.btnApplyCardTotalsNext.addEventListener("click", () => applyCardTotalsToEntry(true));
    }

    el.btnExportJson.addEventListener("click", handleExportJson);
    if (el.btnGotoRulesEvents) {
      el.btnGotoRulesEvents.addEventListener("click", () => switchTab("rules"));
    }
    el.btnImportTrigger.addEventListener("click", () => el.inputImportJson.click());
    el.inputImportJson.addEventListener("change", handleImportJson);
    el.btnRestoreSample.addEventListener("click", handleRestoreSample);

    el.authForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      el.authError.hidden = true;
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email: el.authEmail.value.trim(), password: el.authPassword.value });
      if (error) {
        el.authError.textContent = `ログインに失敗しました: ${error.message}`;
        el.authError.hidden = false;
        return;
      }
      currentUser = data.user;
      await enterAuthenticatedApp();
      showToast("ログインしました");
    });

    el.btnLogout.addEventListener("click", async () => {
      if (!supabaseClient) return;
      await supabaseClient.auth.signOut();
      currentUser = null;
      records = [];
      dailyRecords = [];
      aiReports = [];
      aiUsageLogs = [];
      specialEvents = [];
      el.appShell.hidden = true;
      el.btnLogout.hidden = true;
      el.authGate.hidden = false;
      el.authPassword.value = "";
      showToast("ログアウトしました");
    });

    if (isCloudMode) {
      supabaseClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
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
  };

  document.addEventListener("DOMContentLoaded", init);
})();
