// 家計簿アプリ共通ビジネスロジック（ブラウザ & Node.js テスト兼用）
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.KakeiboLogic = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const toSignedInt = (v) => {
    if (typeof v === "number") {
      return Number.isFinite(v) ? Math.round(v) : 0;
    }
    if (typeof v === "string") {
      const cleaned = v.replace(/[¥￥,\s円]/g, "").trim();
      if (!cleaned) return 0;
      const n = Number(cleaned);
      return Number.isFinite(n) ? Math.round(n) : 0;
    }
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n) : 0;
  };

  const normalizeCardName = (cardName) => {
    const raw = String(cardName || "").trim();
    if (!raw) return "その他";
    if (raw.includes("楽天")) return "楽天カード";
    if (raw.toLowerCase().includes("paypay")) return "PayPayカード";
    return raw;
  };

  const normalizeCardDate = (dateStr, fallbackMonth = "") => {
    const raw = String(dateStr || "").trim();
    if (!raw) return "";
    const fallbackYear = /^\d{4}-\d{2}/.test(fallbackMonth) ? fallbackMonth.slice(0, 4) : "";

    let m = raw.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
    if (m) {
      return `${m[1]}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[3])).padStart(2, "0")}`;
    }

    m = raw.match(/^(\d{1,2})[-/.月](\d{1,2})日?$/);
    if (m) {
      const mm = String(Number(m[1])).padStart(2, "0");
      const dd = String(Number(m[2])).padStart(2, "0");
      return fallbackYear ? `${fallbackYear}-${mm}-${dd}` : `${mm}/${dd}`;
    }

    return raw;
  };

  const normalizeCardItem = (item, fallbackMonth = "") => {
    const it = item && typeof item === "object" ? item : {};
    return {
      date: normalizeCardDate(it.date, fallbackMonth),
      card: normalizeCardName(it.card),
      merchant: String(it.merchant || "").trim(),
      amount: toSignedInt(it.amount),
      category: String(it.category || "その他").trim() || "その他",
    };
  };

  const isSummaryRow = (merchant) => {
    const s = String(merchant || "").replace(/\s+/g, "");
    if (!s) return false;
    return /^(回数指定払い)?小計$|^合計$|^総合計$|^ご請求金額$|^利用合計$|^お支払合計$/.test(s);
  };

  const dedupeCardItems = (items, fallbackMonth = "") => {
    const list = Array.isArray(items) ? items : [];
    const seen = new Set();
    const deduped = [];
    for (const raw of list) {
      const it = normalizeCardItem(raw, fallbackMonth);
      if (isSummaryRow(it.merchant)) continue;
      const key = `${it.card}|${it.date}|${it.merchant}|${it.amount}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(it);
      }
    }
    return deduped;
  };

  const calcCardTotals = (items) => {
    const list = Array.isArray(items) ? items : [];
    let rakutenTotal = 0;
    let paypayTotal = 0;
    let otherTotal = 0;
    for (const raw of list) {
      const card = normalizeCardName(raw?.card);
      const amt = toSignedInt(raw?.amount);
      if (card === "楽天カード") rakutenTotal += amt;
      else if (card === "PayPayカード") paypayTotal += amt;
      else otherTotal += amt;
    }
    return { rakutenTotal, paypayTotal, otherTotal };
  };

  const mergeCardItems = ({
    existingItems = [],
    newItems = [],
    cardHint = "auto",
    append = false,
    fallbackMonth = "",
  }) => {
    const normalizedExisting = (Array.isArray(existingItems) ? existingItems : []).map((it) =>
      normalizeCardItem(it, fallbackMonth)
    );
    const normalizedNew = (Array.isArray(newItems) ? newItems : []).map((it) => {
      const base = normalizeCardItem(it, fallbackMonth);
      if (cardHint === "rakuten") base.card = "楽天カード";
      else if (cardHint === "paypay") base.card = "PayPayカード";
      return base;
    });

    let merged;
    if (append) {
      merged = [...normalizedExisting, ...normalizedNew];
    } else if (cardHint === "rakuten") {
      const keptOther = normalizedExisting.filter((it) => it.card !== "楽天カード");
      merged = [...normalizedNew, ...keptOther];
    } else if (cardHint === "paypay") {
      const keptOther = normalizedExisting.filter((it) => it.card !== "PayPayカード");
      merged = [...keptOther, ...normalizedNew];
    } else {
      merged = normalizedNew;
    }

    const cardItems = dedupeCardItems(merged, fallbackMonth);
    const totals = calcCardTotals(cardItems);
    return { cardItems, ...totals };
  };

  const getPrevMonthString = (ym) => {
    const parts = String(ym || "").split("-").map(Number);
    const y = parts[0];
    const m = parts[1];
    if (!y || !m) return "";
    const d = new Date(y, m - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };

  const DEFAULT_FIXED_COST_MASTERS = [
    {
      id: "preset-household",
      categoryGroup: "基本生活費・固定費",
      name: "家計（月初に出金）",
      budgetAmount: 100000,
      cycle: "毎月",
      paymentMethod: "三井住友銀行",
      memo: "月初に出金・当月分の支出としてカウント",
      sortOrder: 1,
    },
    {
      id: "preset-scholarship",
      categoryGroup: "基本生活費・固定費",
      name: "奨学金（27日引落）",
      budgetAmount: 26000,
      cycle: "毎月",
      paymentMethod: "三井住友銀行",
      memo: "予定枠26,000円（11月実績 25,559円）",
      sortOrder: 2,
    },
    {
      id: "preset-mobile",
      categoryGroup: "基本生活費・固定費",
      name: "携帯電話",
      budgetAmount: 3865,
      cycle: "毎月",
      paymentMethod: "PayPayカード（楽天銀行引落）",
      memo: "旧予算ベース ※実際の請求額に合わせて調整",
      sortOrder: 3,
    },
    {
      id: "preset-hair-removal",
      categoryGroup: "カード通常枠",
      name: "脱毛",
      budgetAmount: 14000,
      cycle: "毎月",
      paymentMethod: "楽天カード",
      memo: "カード通常枠42,000円の内訳",
      sortOrder: 4,
    },
    {
      id: "preset-lunch",
      categoryGroup: "カード通常枠",
      name: "昼食代",
      budgetAmount: 10000,
      cycle: "毎月",
      paymentMethod: "カード通常枠",
      memo: "カード通常枠42,000円の内訳",
      sortOrder: 5,
    },
    {
      id: "preset-free",
      categoryGroup: "カード通常枠",
      name: "自由費（コンビニ・外食・交際費など）",
      budgetAmount: 8100,
      cycle: "毎月",
      paymentMethod: "カード通常枠",
      memo: "カード通常枠42,000円の内訳",
      sortOrder: 6,
    },
    {
      id: "preset-nisa",
      categoryGroup: "カード通常枠",
      name: "つみたてNISA（楽天証券）",
      budgetAmount: 6000,
      cycle: "毎月",
      paymentMethod: "楽天カード",
      memo: "カード通常枠42,000円の内訳",
      sortOrder: 7,
    },
    {
      id: "preset-salon",
      categoryGroup: "カード通常枠",
      name: "美容院",
      budgetAmount: 3900,
      cycle: "毎月",
      paymentMethod: "楽天カード",
      memo: "カード通常枠42,000円の内訳",
      sortOrder: 8,
    },
    {
      id: "preset-google-ai",
      categoryGroup: "別枠（スポット年払い）",
      name: "Google AIプロ（年額）",
      budgetAmount: 14500,
      cycle: "年1回",
      paymentMethod: "スポット年払い",
      memo: "毎月の予算計算からは除外。来年は年額29,000円へ自動更新のため10月20日19時に継続見直し通知を設定済",
      sortOrder: 9,
    },
  ];

  const ACCOUNT_RULES = {
    incomeBaseline: 170000,
    cutoffRule: "口座から実際にお金が動いた日（25日給料・27日引落）をその月の確定収支とする。月初に出金する家計10万円は当月分の支出としてカウント。",
    accounts: [
      {
        bank: "三井住友銀行",
        role: "メイン・給料受取＆予備費プール",
        detail: "給与（25日頃）受取、家計10万円出金、奨学金引落。カード枠超過分や17万円基準不足分は残業代（足りなければ3ヶ月ごとの手当4.5万円）から楽天銀行へ補填。残った黒字は来年6月からの住民税用予備費として残す。",
      },
      {
        bank: "りそな銀行",
        role: "毎月1万円の貯蓄口座",
        detail: "会社からの立替交通費（通常6,000円前後）を受け取り、足りない差額を三井住友銀行から振り替えて毎月合計10,000円を必ず積み立てる。",
      },
      {
        bank: "楽天銀行",
        role: "カード引き落とし専用口座",
        detail: "毎月27日のカード引き落とし（基本42,000円＋携帯代＋補填分）に備えて資金を隔離しておく。",
      },
    ],
  };

  const summarizeFixedCostMasters = (masters) => {
    const list = Array.isArray(masters) ? masters : [];
    let fixedBaseTotal = 0;
    let cardBudgetTotal = 0;
    let annualSpotTotal = 0;
    for (const m of list) {
      const amt = toSignedInt(m?.budgetAmount ?? m?.budget_amount);
      const group = String(m?.categoryGroup ?? m?.category_group ?? "");
      if (group === "カード通常枠") cardBudgetTotal += amt;
      else if (group.includes("別枠") || m?.cycle === "年1回") annualSpotTotal += amt;
      else fixedBaseTotal += amt;
    }
    return {
      fixedBaseTotal,
      cardBudgetTotal,
      monthlyBaselineTotal: fixedBaseTotal + cardBudgetTotal,
      annualSpotTotal,
    };
  };

  const mapFixedCostMastersToMonthlyExpense = (masters) => {
    const list = Array.isArray(masters) ? masters : [];
    const result = {
      household: 0,
      scholarship: 0,
      rakutenCard: 0,
      paypayCard: 0,
      spot: 0,
      spotMemoItems: [],
      copiedCount: 0,
      skippedAnnualCount: 0,
    };

    for (const m of list) {
      const amt = Math.max(0, toSignedInt(m?.budgetAmount ?? m?.budget_amount));
      const group = String(m?.categoryGroup ?? m?.category_group ?? "");
      const cycle = String(m?.cycle ?? "");
      if (group.includes("別枠") || cycle === "年1回") {
        result.skippedAnnualCount += 1;
        continue;
      }
      if (amt <= 0) continue;

      const name = String(m?.name ?? "");
      const payment = String(m?.paymentMethod ?? m?.payment_method ?? "");
      const paymentLower = payment.toLowerCase();

      if (name.includes("家計")) {
        result.household += amt;
      } else if (name.includes("奨学金")) {
        result.scholarship += amt;
      } else if (paymentLower.includes("paypay") || payment.includes("ペイペイ")) {
        result.paypayCard += amt;
      } else if (payment.includes("楽天カード") || (payment.includes("楽天") && !payment.includes("楽天銀行"))) {
        result.rakutenCard += amt;
      } else if (group === "カード通常枠") {
        result.rakutenCard += amt;
      } else {
        result.spot += amt;
        if (name) result.spotMemoItems.push(name);
      }
      result.copiedCount += 1;
    }

    return {
      ...result,
      spotMemo: result.spotMemoItems.join(" / "),
      total: result.household + result.scholarship + result.rakutenCard + result.paypayCard + result.spot,
    };
  };

  const resolveMonthlyUpsertFallback = (errorMessage, current = { includeNisa: true, includeSpotMemo: true }) => {
    const msg = String(errorMessage || "").toLowerCase();
    const includeNisa = current?.includeNisa !== false;
    const includeSpotMemo = current?.includeSpotMemo !== false;

    const missingNisa = includeNisa && (msg.includes("nisa_principal") || msg.includes("nisa_balance") || msg.includes("nisa_"));
    const missingSpotMemo = includeSpotMemo && msg.includes("spot_memo");

    if (!missingNisa && !missingSpotMemo) {
      return { shouldRetry: false, includeNisa, includeSpotMemo };
    }
    return {
      shouldRetry: true,
      includeNisa: missingNisa ? false : includeNisa,
      includeSpotMemo: missingSpotMemo ? false : includeSpotMemo,
    };
  };

  const mergeMonthlyNisaFromRow = (row, localEntry) => {
    const hasDbNisaPrincipal = Boolean(row) && Object.prototype.hasOwnProperty.call(row, "nisa_principal");
    const hasDbNisaBalance = Boolean(row) && Object.prototype.hasOwnProperty.call(row, "nisa_balance");
    const dbHasNisaColumns = hasDbNisaPrincipal && hasDbNisaBalance;

    const localPrincipal = Math.max(0, toSignedInt(localEntry?.nisaPrincipal));
    const localBalance = Math.max(0, toSignedInt(localEntry?.nisaBalance));

    if (!dbHasNisaColumns) {
      return {
        nisaPrincipal: hasDbNisaPrincipal ? Math.max(0, toSignedInt(row.nisa_principal)) : localPrincipal,
        nisaBalance: hasDbNisaBalance ? Math.max(0, toSignedInt(row.nisa_balance)) : localBalance,
        dbHasNisaColumns: false,
        needsBackfill: false,
      };
    }

    const dbPrincipal = Math.max(0, toSignedInt(row.nisa_principal));
    const dbBalance = Math.max(0, toSignedInt(row.nisa_balance));
    const canBackfill =
      dbPrincipal === 0 &&
      dbBalance === 0 &&
      Boolean(localEntry?.pendingSync) &&
      (localPrincipal > 0 || localBalance > 0);

    if (canBackfill) {
      return {
        nisaPrincipal: localPrincipal,
        nisaBalance: localBalance,
        dbHasNisaColumns: true,
        needsBackfill: true,
      };
    }

    return {
      nisaPrincipal: dbPrincipal,
      nisaBalance: dbBalance,
      dbHasNisaColumns: true,
      needsBackfill: false,
    };
  };

  const getNextMonthString = (ym) => {
    if (!/^\d{4}-\d{2}$/.test(String(ym || ""))) return "";
    const [y, m] = String(ym).split("-").map(Number);
    const d = new Date(y, m, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };

  const summarizeWeeklyDaily = (dailyRecords, targetMonth) => {
    const list = Array.isArray(dailyRecords)
      ? dailyRecords.filter((r) => String(r?.date || "").startsWith(String(targetMonth || "")))
      : [];
    const weeks = [
      { week: 1, label: "第1週 (1-7日)", cashTotal: 0, wasteTotal: 0, count: 0, wasteCount: 0 },
      { week: 2, label: "第2週 (8-14日)", cashTotal: 0, wasteTotal: 0, count: 0, wasteCount: 0 },
      { week: 3, label: "第3週 (15-21日)", cashTotal: 0, wasteTotal: 0, count: 0, wasteCount: 0 },
      { week: 4, label: "第4週 (22-28日)", cashTotal: 0, wasteTotal: 0, count: 0, wasteCount: 0 },
      { week: 5, label: "第5週 (29-31日)", cashTotal: 0, wasteTotal: 0, count: 0, wasteCount: 0 },
    ];
    let totalCash = 0;
    let totalWaste = 0;
    for (const r of list) {
      const day = parseInt(String(r.date).slice(8, 10), 10);
      if (!Number.isFinite(day) || day < 1 || day > 31) continue;
      const wIdx = Math.min(4, Math.floor((day - 1) / 7));
      const cash = Math.max(0, toSignedInt(r.cashAmount));
      const waste = Math.max(0, toSignedInt(r.wasteAmount));
      weeks[wIdx].cashTotal += cash;
      weeks[wIdx].wasteTotal += waste;
      weeks[wIdx].count += 1;
      if (r.isWasteful || waste > 0) weeks[wIdx].wasteCount += 1;
      totalCash += cash;
      totalWaste += waste;
    }
    return { weeks, totalCash, totalWaste, totalCount: list.length };
  };

  const calcCardFixedVsVariable = (cardItems, fixedCostMasters = []) => {
    const items = Array.isArray(cardItems) ? cardItems : [];
    const masters = Array.isArray(fixedCostMasters) ? fixedCostMasters : [];
    const cardMasterKeywords = masters
      .filter((m) => {
        const pm = String(m?.payment_method || m?.paymentMethod || "").toLowerCase();
        const cat = String(m?.category_group || m?.categoryGroup || "");
        return pm.includes("カード") || pm.includes("paypay") || pm.includes("楽天") || cat === "別枠（スポット年払い）";
      })
      .map((m) => String(m?.name || "").trim().toLowerCase())
      .filter((n) => n.length >= 2);

    let fixedTotal = 0;
    let variableTotal = 0;
    let fixedItemsCount = 0;
    let variableItemsCount = 0;

    for (const raw of items) {
      const amt = toSignedInt(raw?.amount);
      const cat = String(raw?.category || "").toLowerCase();
      const merchant = String(raw?.merchant || "").toLowerCase();
      const isFixedCategory = cat.includes("固定費") || cat.includes("サブスク");
      const matchesMaster = cardMasterKeywords.some((kw) => merchant.includes(kw));

      if (isFixedCategory || matchesMaster) {
        fixedTotal += amt;
        fixedItemsCount += 1;
      } else {
        variableTotal += amt;
        variableItemsCount += 1;
      }
    }

    return {
      total: fixedTotal + variableTotal,
      fixedTotal,
      variableTotal,
      fixedItemsCount,
      variableItemsCount,
    };
  };

  const summarizeWeeklyCard = (cardItems, fixedCostMasters = [], targetMonth = "") => {
    const items = Array.isArray(cardItems) ? cardItems : [];
    const masters = Array.isArray(fixedCostMasters) ? fixedCostMasters : [];
    const cardMasterKeywords = masters
      .filter((m) => {
        const pm = String(m?.payment_method || m?.paymentMethod || "").toLowerCase();
        const cat = String(m?.category_group || m?.categoryGroup || "");
        return pm.includes("カード") || pm.includes("paypay") || pm.includes("楽天") || cat === "別枠（スポット年払い）";
      })
      .map((m) => String(m?.name || "").trim().toLowerCase())
      .filter((n) => n.length >= 2);

    const weeks = [
      { week: 1, variableTotal: 0, fixedTotal: 0, count: 0 },
      { week: 2, variableTotal: 0, fixedTotal: 0, count: 0 },
      { week: 3, variableTotal: 0, fixedTotal: 0, count: 0 },
      { week: 4, variableTotal: 0, fixedTotal: 0, count: 0 },
      { week: 5, variableTotal: 0, fixedTotal: 0, count: 0 },
    ];
    let undatedVariable = 0;
    let undatedFixed = 0;
    let totalVariable = 0;
    let totalFixed = 0;

    for (const raw of items) {
      const amt = toSignedInt(raw?.amount);
      const cat = String(raw?.category || "").toLowerCase();
      const merchant = String(raw?.merchant || "").toLowerCase();
      const isFixed = cat.includes("固定費") || cat.includes("サブスク") || cardMasterKeywords.some((kw) => merchant.includes(kw));

      const normDate = normalizeCardDate(raw?.date, targetMonth);
      const m = normDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const day = m ? parseInt(m[3], 10) : NaN;
      const matchesMonth = !targetMonth || !m || `${m[1]}-${m[2]}` === targetMonth;

      if (isFixed) totalFixed += amt;
      else totalVariable += amt;

      if (Number.isFinite(day) && day >= 1 && day <= 31 && matchesMonth) {
        const wIdx = Math.min(4, Math.floor((day - 1) / 7));
        if (isFixed) weeks[wIdx].fixedTotal += amt;
        else weeks[wIdx].variableTotal += amt;
        weeks[wIdx].count += 1;
      } else {
        if (isFixed) undatedFixed += amt;
        else undatedVariable += amt;
      }
    }

    return { weeks, undatedVariable, undatedFixed, totalVariable, totalFixed };
  };

  const resolveCurrentMonthGoal = (aiReports, targetMonth) => {
    const list = Array.isArray(aiReports) ? aiReports : [];
    const currReport = list.find((r) => r?.month === targetMonth);
    const currGoal = String(currReport?.current_month_goal || "").trim();
    if (currGoal) {
      return { goal: currGoal, source: "current_month", sourceMonth: targetMonth };
    }
    const prevMonth = getPrevMonthString(targetMonth);
    const prevReport = prevMonth ? list.find((r) => r?.month === prevMonth) : null;
    const prevNextGoal = String(prevReport?.next_month_goal || "").trim();
    if (prevNextGoal) {
      return { goal: prevNextGoal, source: "prev_month_next_goal", sourceMonth: prevMonth };
    }
    return { goal: "", source: "none", sourceMonth: "" };
  };

  const resolveDefaultChatScope = (targetMonth, todayStr) => {
    const today = String(todayStr || "");
    const todayYm = today.slice(0, 7);
    const day = parseInt(today.slice(8, 10), 10);
    if (targetMonth && todayYm && targetMonth === todayYm && Number.isFinite(day) && day < 25) {
      return "weekly";
    }
    return "monthly";
  };

  const resolveAiReportUpsertFallback = (errorMessage, current = { includeCurrentGoal: true }) => {
    const msg = String(errorMessage || "").toLowerCase();
    const includeCurrentGoal = current?.includeCurrentGoal !== false;
    const missingCurrentGoal = includeCurrentGoal && msg.includes("current_month_goal");
    if (!missingCurrentGoal) {
      return { shouldRetry: false, includeCurrentGoal };
    }
    return { shouldRetry: true, includeCurrentGoal: false };
  };

  const WEALTH_CONSTITUTION = {
    monthlyBase: 171865,
    defenseGoal: 1360000,
    travelGoal: 1500000,
    enoughGoal: 2860000,
    convictionMaxPercent: 20,
    crashWaitDays: 7,
    investmentStyle: "コア＆確信型（NISAインデックス＋優待・インフラ株：ソフトバンク/NTT）",
    crashRule: "暴落時も最低7日間（1週間）は絶対に売らず、頭を冷やしてからマニュアルを読み直して判断する",
  };

  const calcWealthMetrics = (record, options = {}) => {
    const monthlyBase = Math.max(1, toSignedInt(options?.monthlyBase) || WEALTH_CONSTITUTION.monthlyBase);
    const defenseGoal = Math.max(1, toSignedInt(options?.defenseGoal) || WEALTH_CONSTITUTION.defenseGoal);
    const travelGoal = Math.max(1, toSignedInt(options?.travelGoal) || WEALTH_CONSTITUTION.travelGoal);
    const enoughGoal = defenseGoal + travelGoal;

    const bal = record?.balances || {};
    const cashTotal = Math.max(0, toSignedInt(bal.smbc)) + Math.max(0, toSignedInt(bal.resona)) + Math.max(0, toSignedInt(bal.rakuten));
    const nisaBalance = Math.max(0, toSignedInt(bal.nisaBalance));
    const stockBalance = Math.max(0, toSignedInt(bal.stockBalance));
    const scholarshipDebt = Math.max(0, toSignedInt(bal.scholarshipDebt));

    const investTotal = nisaBalance + stockBalance;
    const grossAssets = cashTotal + investTotal;
    const netWorth = grossAssets - scholarshipDebt;

    const runwayMonths = Math.round((cashTotal / monthlyBase) * 10) / 10;
    const enoughPercent = Math.min(100, Math.round((cashTotal / enoughGoal) * 1000) / 10);
    const enoughDiff = Math.max(0, enoughGoal - cashTotal);
    const defensePercent = Math.min(100, Math.round((cashTotal / defenseGoal) * 1000) / 10);
    const defenseDiff = Math.max(0, defenseGoal - cashTotal);

    const defenseBucket = Math.min(defenseGoal, cashTotal);
    const travelBucket = Math.min(travelGoal, Math.max(0, cashTotal - defenseGoal));
    const defenseBucketPercent = Math.min(100, Math.round((defenseBucket / defenseGoal) * 1000) / 10);
    const travelBucketPercent = Math.min(100, Math.round((travelBucket / travelGoal) * 1000) / 10);

    const corePercent = investTotal > 0 ? Math.round((nisaBalance / investTotal) * 1000) / 10 : 100;
    const convictionPercent = investTotal > 0 ? Math.round((stockBalance / investTotal) * 1000) / 10 : 0;
    const isConvictionOverLimit = investTotal > 0 && convictionPercent > WEALTH_CONSTITUTION.convictionMaxPercent;

    let phaseLabel = "守りの土台づくり（まず3ヶ月＝52万へ）";
    if (cashTotal >= enoughGoal) {
      phaseLabel = "🎉 十分（Enough）達成！満喫旅へ出発可能";
    } else if (cashTotal >= defenseGoal) {
      phaseLabel = "防衛6ヶ月クリア！次は旅行予算（150万）へ";
    } else if (cashTotal >= Math.round(monthlyBase * 3)) {
      phaseLabel = "3ヶ月防衛クリア！6ヶ月（136万）へ積み上げ中";
    }

    return {
      cashTotal,
      nisaBalance,
      stockBalance,
      investTotal,
      scholarshipDebt,
      grossAssets,
      netWorth,
      runwayMonths,
      enoughGoal,
      enoughPercent,
      enoughDiff,
      defenseGoal,
      defensePercent,
      defenseDiff,
      travelGoal,
      defenseBucket,
      travelBucket,
      defenseBucketPercent,
      travelBucketPercent,
      corePercent,
      convictionPercent,
      isConvictionOverLimit,
      phaseLabel,
    };
  };

  const getUpcomingSpecialEvents = (specialEvents, currentYm, limit = 3) => {
    const list = Array.isArray(specialEvents) ? specialEvents : [];
    const baseYm = /^\d{4}-\d{2}$/.test(String(currentYm || "")) ? String(currentYm) : "";
    return list
      .filter((ev) => ev && String(ev.target_month || "") >= baseYm)
      .slice()
      .sort((a, b) => String(a.target_month || "").localeCompare(String(b.target_month || "")))
      .slice(0, Math.max(1, limit));
  };

  const resolveMonthlyWealthUpsertFallback = (
    errorMessage,
    current = { includeNisa: true, includeSpotMemo: true, includeWealthV6: true }
  ) => {
    const msg = String(errorMessage || "").toLowerCase();
    const includeNisa = current?.includeNisa !== false;
    const includeSpotMemo = current?.includeSpotMemo !== false;
    const includeWealthV6 = current?.includeWealthV6 !== false;

    const missingNisa = includeNisa && (msg.includes("nisa_principal") || msg.includes("nisa_balance") || msg.includes("nisa_"));
    const missingSpotMemo = includeSpotMemo && msg.includes("spot_memo");
    const missingWealthV6 = includeWealthV6 && (msg.includes("stock_balance") || msg.includes("scholarship_debt"));

    if (!missingNisa && !missingSpotMemo && !missingWealthV6) {
      return { shouldRetry: false, includeNisa, includeSpotMemo, includeWealthV6 };
    }
    return {
      shouldRetry: true,
      includeNisa: missingNisa ? false : includeNisa,
      includeSpotMemo: missingSpotMemo ? false : includeSpotMemo,
      includeWealthV6: missingWealthV6 ? false : includeWealthV6,
    };
  };

  const mergeMonthlyWealthFromRow = (row, localEntry) => {
    const hasDbStock = Boolean(row) && Object.prototype.hasOwnProperty.call(row, "stock_balance");
    const hasDbDebt = Boolean(row) && Object.prototype.hasOwnProperty.call(row, "scholarship_debt");
    const dbHasWealthColumns = hasDbStock && hasDbDebt;

    const localStock = Math.max(0, toSignedInt(localEntry?.stockBalance));
    const localDebt = Math.max(0, toSignedInt(localEntry?.scholarshipDebt));

    if (!dbHasWealthColumns) {
      return {
        stockBalance: hasDbStock ? Math.max(0, toSignedInt(row.stock_balance)) : localStock,
        scholarshipDebt: hasDbDebt ? Math.max(0, toSignedInt(row.scholarship_debt)) : localDebt,
        dbHasWealthColumns: false,
        needsBackfill: false,
      };
    }

    const dbStock = Math.max(0, toSignedInt(row.stock_balance));
    const dbDebt = Math.max(0, toSignedInt(row.scholarship_debt));
    const canBackfill =
      dbStock === 0 &&
      dbDebt === 0 &&
      Boolean(localEntry?.pendingSync) &&
      (localStock > 0 || localDebt > 0);

    if (canBackfill) {
      return {
        stockBalance: localStock,
        scholarshipDebt: localDebt,
        dbHasWealthColumns: true,
        needsBackfill: true,
      };
    }

    return {
      stockBalance: dbStock,
      scholarshipDebt: dbDebt,
      dbHasWealthColumns: true,
      needsBackfill: false,
    };
  };

  return {
    toSignedInt,
    normalizeCardName,
    normalizeCardDate,
    normalizeCardItem,
    isSummaryRow,
    dedupeCardItems,
    calcCardTotals,
    mergeCardItems,
    getPrevMonthString,
    getNextMonthString,
    summarizeWeeklyDaily,
    calcCardFixedVsVariable,
    summarizeWeeklyCard,
    resolveCurrentMonthGoal,
    resolveDefaultChatScope,
    resolveAiReportUpsertFallback,
    WEALTH_CONSTITUTION,
    calcWealthMetrics,
    getUpcomingSpecialEvents,
    resolveMonthlyWealthUpsertFallback,
    mergeMonthlyWealthFromRow,
    DEFAULT_FIXED_COST_MASTERS,
    ACCOUNT_RULES,
    summarizeFixedCostMasters,
    mapFixedCostMastersToMonthlyExpense,
    resolveMonthlyUpsertFallback,
    mergeMonthlyNisaFromRow,
  };
});
