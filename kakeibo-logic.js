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
  };
});
