/**
 * 長期家計分析・資産推移Webアプリ メインスクリプト
 * すべてのデータはブラウザの localStorage のみに保存し、外部送信は行いません。
 */

(() => {
  "use strict";

  // localStorage 保存用キー
  const STORAGE_KEY = "kakeibo_monthly_records_v1";
  const INIT_FLAG_KEY = "kakeibo_initialized_v1";

  // 想定基準値（ルールに基づく目安）
  const BASELINE_EXPENSE = 171865;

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
  let monthlyChartInstance = null;
  let assetsChartInstance = null;

  // DOM要素キャッシュ
  const el = {
    tabBtns: document.querySelectorAll(".tab-btn"),
    tabContents: document.querySelectorAll(".tab-content"),
    analysisYear: document.getElementById("analysis-year"),
    chartYearLabel: document.getElementById("chart-year-label"),

    // KPI
    kpiAnnualIncome: document.getElementById("kpi-annual-income"),
    kpiIncomeAvg: document.getElementById("kpi-income-avg"),
    kpiAnnualExpense: document.getElementById("kpi-annual-expense"),
    kpiExpenseAvg: document.getElementById("kpi-expense-avg"),
    kpiAnnualBalance: document.getElementById("kpi-annual-balance"),
    kpiSavingsRate: document.getElementById("kpi-savings-rate"),
    kpiLatestAssets: document.getElementById("kpi-latest-assets"),
    kpiLatestMonth: document.getElementById("kpi-latest-month"),

    // テーブル
    yearlyTbody: document.getElementById("yearly-comparison-tbody"),
    monthlyListTbody: document.getElementById("monthly-list-tbody"),
    recordCount: document.getElementById("record-count"),

    // フォーム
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
    btnExportJson: document.getElementById("btn-export-json"),
    btnImportTrigger: document.getElementById("btn-import-trigger"),
    inputImportJson: document.getElementById("input-import-json"),
    btnRestoreSample: document.getElementById("btn-restore-sample"),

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
   * レコードの集計値を計算して返す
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
   * localStorage からデータを読み込む（初回はサンプルを投入）
   */
  function loadRecords() {
    const initialized = localStorage.getItem(INIT_FLAG_KEY);
    const raw = localStorage.getItem(STORAGE_KEY);

    if (!initialized && !raw) {
      records = JSON.parse(JSON.stringify(SAMPLE_RECORDS));
      saveRecords();
      localStorage.setItem(INIT_FLAG_KEY, "1");
      return;
    }

    try {
      const parsed = JSON.parse(raw || "[]");
      records = Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error("保存データの読み込みに失敗しました:", e);
      records = [];
    }
    sortRecords();
  }

  /**
   * localStorage にデータを保存
   */
  function saveRecords() {
    sortRecords();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    localStorage.setItem(INIT_FLAG_KEY, "1");
  }

  /**
   * 年月昇順にソート
   */
  function sortRecords() {
    records.sort((a, b) => a.month.localeCompare(b.month));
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
   * フォームのリアルタイム計算を更新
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
   * フォームを新規入力状態にリセット
   */
  function resetForm() {
    el.form.reset();
    // デフォルトで今月または最新月の翌月などを設定してもよいが、現在年月を設定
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
   * 指定月のデータをフォームに読み込んで編集状態にする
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
   * 指定月のデータを削除
   */
  function deleteRecord(month) {
    if (!confirm(`${month} のデータを削除してもよろしいですか？`)) {
      return;
    }
    records = records.filter((r) => r.month !== month);
    saveRecords();
    renderAll();
    showToast(`${month} のデータを削除しました`);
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

    // 選択年のレコード集計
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

    // 全期間での最新総資産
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

    // 年ごとにグループ化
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

    // 1. 選択年の月別収支グラフ（1月〜12月）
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
    if (monthlyChartInstance) {
      monthlyChartInstance.destroy();
    }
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

    // 2. 全期間 3口座総資産推移グラフ
    const assetLabels = records.map((r) => r.month);
    const smbcSeries = records.map((r) => r.balances?.smbc || 0);
    const resonaSeries = records.map((r) => r.balances?.resona || 0);
    const rakutenSeries = records.map((r) => r.balances?.rakuten || 0);
    const totalAssetSeries = records.map((r) => calcRecordTotals(r).totalAssets);

    const ctxAssets = document.getElementById("assetsChart").getContext("2d");
    if (assetsChartInstance) {
      assetsChartInstance.destroy();
    }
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
   * 月次データ一覧テーブルを描画
   */
  function renderMonthlyList() {
    el.recordCount.textContent = `${records.length}件`;
    el.monthlyListTbody.innerHTML = "";

    if (records.length === 0) {
      el.monthlyListTbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;">登録されたデータがありません</td></tr>`;
      return;
    }

    // 新しい年月が上に来るように逆順表示
    const descRecords = [...records].reverse();
    descRecords.forEach((rec) => {
      const t = calcRecordTotals(rec);
      const tr = document.createElement("tr");

      // XSS防止のためメモはテキストノードとして扱う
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
   * 画面全体を再描画
   */
  function renderAll() {
    renderDashboard();
    renderMonthlyList();
  }

  /**
   * フォーム送信（新規登録・上書き更新）
   */
  function handleFormSubmit(e) {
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

    const existingIdx = records.findIndex((r) => r.month === month);
    if (existingIdx >= 0) {
      records[existingIdx] = newRecord;
      showToast(`${month} のデータを更新しました`);
    } else {
      records.push(newRecord);
      showToast(`${month} のデータを新規保存しました`);
    }

    saveRecords();
    renderAll();
    el.formTitle.textContent = `月次データの編集（${month}）`;
  }

  /**
   * JSONエクスポート
   */
  function handleExportJson() {
    const payload = {
      app: "kakeibo-app",
      version: 1,
      exportedAt: new Date().toISOString(),
      records,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    a.href = url;
    a.download = `kakeibo-backup-${today}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("JSONバックアップをダウンロードしました");
  }

  /**
   * JSONインポート
   */
  function handleImportJson(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const importedRecords = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.records)
          ? parsed.records
          : null;

        if (!importedRecords) {
          throw new Error("不正なJSON形式です");
        }

        // 最低限のフォーマット検証
        const valid = importedRecords.every(
          (r) => r && typeof r.month === "string" && /^\d{4}-\d{2}$/.test(r.month)
        );
        if (!valid) {
          throw new Error("年月フォーマット（YYYY-MM）が含まれていません");
        }

        if (
          !confirm(
            `${importedRecords.length}件のデータを復元します。現在のデータは上書きされますがよろしいですか？`
          )
        ) {
          return;
        }

        records = importedRecords;
        saveRecords();
        renderAll();
        showToast(`${records.length}件のデータを復元しました`);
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
  function handleRestoreSample() {
    if (
      !confirm(
        "現在のデータを消去し、初期サンプルデータ（2026-11）のみの状態に戻しますか？"
      )
    ) {
      return;
    }
    records = JSON.parse(JSON.stringify(SAMPLE_RECORDS));
    saveRecords();
    renderAll();
    resetForm();
    showToast("サンプルデータにリセットしました");
  }

  /**
   * イベントリスナー登録と初期化
   */
  function init() {
    loadRecords();

    // タブ切り替え
    el.tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // 年選択変更
    el.analysisYear.addEventListener("change", renderDashboard);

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

    // バックアップ・復元
    el.btnExportJson.addEventListener("click", handleExportJson);
    el.btnImportTrigger.addEventListener("click", () => el.inputImportJson.click());
    el.inputImportJson.addEventListener("change", handleImportJson);
    el.btnRestoreSample.addEventListener("click", handleRestoreSample);

    resetForm();
    renderAll();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
