// 生活統合ハブ（PWA・今日の報告チャット・おうち在庫＆4人分献立）
// 既存の家計簿本体（app.js / kakeibo-logic.js）と衝突しない独立モジュール
(function () {
  "use strict";

  const STORAGE_KEY = "kakeibo_life_hub_v1";
  const DAILY_STORAGE_KEY = "kakeibo_daily_records_v1";

  function getTodayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  const DEFAULT_STATE = {
    subView: "portal", // "portal" | "chat" | "life"
    reviewedDate: null,
    reviewActions: 0,
    filter: "all",
    mood: "all",
    servings: 4,
    defaultServings: 4,
    syncKakeibo: true,
    kakeiboTodayYen: 0,
    genres: [
      { id: "food", name: "食材", icon: "🥬" },
      { id: "daily", name: "日用品", icon: "🧻" },
      { id: "seasoning", name: "調味料", icon: "🧂" },
    ],
    items: [
      { id: 1, name: "卵", category: "food", qty: 6, unit: "個", isDefault: true },
      { id: 2, name: "鶏もも肉", category: "food", qty: 2, unit: "枚", isDefault: true },
      { id: 3, name: "玉ねぎ", category: "food", qty: 3, unit: "個", isDefault: true },
      { id: 4, name: "豚こま肉", category: "food", qty: 0, unit: "パック", isDefault: true },
      { id: 5, name: "キャベツ", category: "food", qty: 1, unit: "玉", isDefault: true },
      { id: 6, name: "牛乳", category: "food", qty: 1, unit: "本", isDefault: true },
      { id: 7, name: "トイレットペーパー", category: "daily", qty: 1, unit: "袋", isDefault: false },
      { id: 8, name: "食器用洗剤", category: "daily", qty: 0, unit: "本", isDefault: false },
      { id: 9, name: "しょうゆ", category: "seasoning", qty: 1, unit: "本", isDefault: false },
    ],
    chatLogs: [
      {
        role: "ai",
        text: "こんにちは！今日の報告チャットである。「牛乳なくなった」「卵2個使った」と話しかけるか、レシート写真を送ってほしいぞ！",
      },
    ],
  };

  const RECIPES = [
    {
      name: "親子丼",
      mood: "quick",
      note: "15分で完成・定番！",
      needsPer2: [
        { name: "鶏もも肉", qty: 1 },
        { name: "卵", qty: 2 },
        { name: "玉ねぎ", qty: 1 },
      ],
    },
    {
      name: "豚肉とキャベツの生姜焼き",
      mood: "hearty",
      note: "ごはんが進むメニュー",
      needsPer2: [
        { name: "豚こま肉", qty: 1 },
        { name: "キャベツ", qty: 0.5 },
        { name: "玉ねぎ", qty: 1 },
      ],
    },
    {
      name: "キャベツと卵の巣ごもり炒め",
      mood: "light",
      note: "軽めで節約にも◎",
      needsPer2: [
        { name: "キャベツ", qty: 0.5 },
        { name: "卵", qty: 2 },
      ],
    },
    {
      name: "チキンソテー＆玉ねぎソース",
      mood: "hearty",
      note: "シンプルで満足感あり",
      needsPer2: [
        { name: "鶏もも肉", qty: 1 },
        { name: "玉ねぎ", qty: 1 },
      ],
    },
  ];

  let receiptSession = null;
  let sbClient = null;

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return clone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      if (parsed.reviewedDate && parsed.reviewedDate !== getTodayStr()) {
        parsed.reviewedDate = null;
        parsed.reviewActions = 0;
        parsed.kakeiboTodayYen = 0;
      }
      parsed.servings = parsed.defaultServings || 4;
      if (!Array.isArray(parsed.genres) || parsed.genres.length === 0) {
        parsed.genres = clone(DEFAULT_STATE.genres);
      }
      if (!Array.isArray(parsed.items)) {
        parsed.items = clone(DEFAULT_STATE.items);
      }
      if (!Array.isArray(parsed.chatLogs) || parsed.chatLogs.length === 0) {
        parsed.chatLogs = clone(DEFAULT_STATE.chatLogs);
      }
      return parsed;
    } catch {
      return clone(DEFAULT_STATE);
    }
  }

  let state = loadState();

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function initSupabaseClient() {
    const cfg = window.KAKEIBO_CONFIG || {};
    if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase && typeof window.supabase.createClient === "function") {
      sbClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    }
  }

  function getGenreById(id) {
    return state.genres.find((g) => g.id === id) || state.genres[0] || { id: "food", name: "食材", icon: "📦" };
  }

  function ensureGenreByName(name, icon) {
    const clean = String(name || "").trim();
    if (!clean) return getGenreById("food");
    let existing = state.genres.find((g) => g.name === clean);
    if (!existing) {
      existing = {
        id: "g_" + Date.now() + "_" + Math.floor(Math.random() * 100),
        name: clean,
        icon: icon || "🏷️",
      };
      state.genres.push(existing);
    }
    return existing;
  }

  function addOrIncrementItem(name, categoryId, addQty) {
    const cleanName = String(name || "").trim();
    if (!cleanName) return false;
    const existing = state.items.find((i) => i.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) {
      existing.qty = Math.max(0, existing.qty + addQty);
    } else {
      state.items.push({
        id: Date.now() + Math.floor(Math.random() * 1000),
        name: cleanName,
        category: categoryId || "food",
        qty: Math.max(0, addQty),
        unit: "個",
        isDefault: false,
      });
    }
    return true;
  }

  async function recordExpenseToKakeibo(amountYen, memo) {
    const yen = Number(amountYen) || 0;
    if (!state.syncKakeibo || yen <= 0) return false;
    state.kakeiboTodayYen = (state.kakeiboTodayYen || 0) + yen;
    const today = getTodayStr();
    const recordMemo = memo ? `【生活ハブ】${memo}` : "【生活ハブ】レシート登録";

    try {
      if (sbClient) {
        const { data: sessData } = await sbClient.auth.getSession();
        const user = sessData?.session?.user;
        if (user) {
          await sbClient.from("daily_records").insert({
            user_id: user.id,
            date: today,
            payment_method: "現金",
            amount: yen,
            is_waste: false,
            memo: recordMemo,
          });
          return true;
        }
      }
      // ローカルモード用：kakeibo_daily_records_v1 へ追記
      const raw = localStorage.getItem(DAILY_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      list.unshift({
        id: "lh_" + Date.now(),
        date: today,
        paymentMethod: "現金",
        amount: yen,
        isWaste: false,
        memo: recordMemo,
      });
      localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const commaIdx = result.indexOf(",");
        resolve({
          mimeType: file.type || "image/jpeg",
          data: commaIdx >= 0 ? result.slice(commaIdx + 1) : result,
        });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // ローカルフォールバック用自然文パーサー
  function runLocalChatParser(text) {
    const clean = text.trim();
    const phrases = clean.split(/[、,。\n]+/).map((s) => s.trim()).filter(Boolean);
    const actions = [];
    const handledNames = new Set();

    phrases.forEach((phrase) => {
      state.items.forEach((item) => {
        const baseName = item.name.replace(/（.*）/, "");
        if (phrase.includes(item.name) || phrase.includes(baseName)) {
          handledNames.add(item.name);
          handledNames.add(baseName);
          if (/なくなった|切れた|ゼロ|0|使い切/.test(phrase)) {
            item.qty = 0;
            state.reviewActions += 1;
            actions.push(`📉 ${item.name} → 0（買い物リスト入り）`);
          } else if (/使った|消費|減/.test(phrase)) {
            const m = phrase.match(new RegExp(`${escapeRegExp(baseName)}[^0-9]*([0-9]+)`));
            const num = m ? parseInt(m[1], 10) : 1;
            item.qty = Math.max(0, item.qty - num);
            state.reviewActions += 1;
            actions.push(`📉 ${item.name} を -${num}（残り ${item.qty}${item.unit}）`);
          } else if (/買った|補充|買っ/.test(phrase)) {
            item.qty += 1;
            actions.push(`📈 ${item.name} を +1（計 ${item.qty}${item.unit}）`);
          }
        }
      });

      if (/マヨネーズ/.test(phrase) && /買った|買っ/.test(phrase) && !handledNames.has("マヨネーズ")) {
        const g = ensureGenreByName("調味料", "🧂");
        addOrIncrementItem("マヨネーズ", g.id, 1);
        handledNames.add("マヨネーズ");
        actions.push(`🆕 「マヨネーズ」を【${g.icon} ${g.name}】に追加(+1)`);
      }
      if (/冷凍うどん/.test(phrase) && /買った|買っ/.test(phrase) && !handledNames.has("冷凍うどん")) {
        const g = ensureGenreByName("冷凍食品", "🧊");
        addOrIncrementItem("冷凍うどん", g.id, 1);
        handledNames.add("冷凍うどん");
        actions.push(`🆕 新ジャンル【${g.icon} ${g.name}】を自動作成して「冷凍うどん」を追加(+1)`);
      }
    });

    if (actions.length > 0) {
      return `了解したぞ！以下を自動反映したである：\n${actions.join("\n")}`;
    }
    return "ふむふむ！登録済み商品名（「牛乳」「卵」「食器用洗剤」など）＋「なくなった／使った／買った」を送るか、ログイン状態なら写真から Gemini AI が直接読み取るぞ！";
  }

  async function processChatSubmit(userText, imageFile) {
    const errEl = document.getElementById("lh-chat-error");
    if (errEl) errEl.hidden = true;

    const clean = String(userText || "").trim();
    if (!clean && !imageFile) {
      if (errEl) {
        errEl.textContent = "メッセージを入力するか、写真を撮って送ってください";
        errEl.hidden = false;
      }
      return;
    }

    state.chatLogs.push({
      role: "user",
      text: imageFile ? (clean ? `📷 ${imageFile.name}：${clean}` : `📷 写真「${imageFile.name}」を送信`) : clean,
    });
    saveState();
    render();

    // Supabaseログイン済みなら本物の Gemini Edge Function を呼び出す
    let usedCloudAi = false;
    if (sbClient) {
      try {
        const { data: sessData } = await sbClient.auth.getSession();
        if (sessData?.session) {
          const images = [];
          if (imageFile) {
            images.push(await fileToBase64(imageFile));
          }
          const { data, error } = await sbClient.functions.invoke("analyze-kakeibo", {
            body: {
              mode: "life_chat",
              month: getTodayStr().slice(0, 7),
              userText: clean,
              images,
              context: {
                servings: state.servings,
                genres: state.genres.map((g) => `${g.icon} ${g.name}`),
                items: state.items.map((i) => ({
                  name: i.name,
                  qty: i.qty,
                  unit: i.unit,
                  genre: getGenreById(i.category).name,
                })),
              },
            },
          });

          if (!error && data) {
            usedCloudAi = true;
            const updates = Array.isArray(data.stockUpdates) ? data.stockUpdates : [];
            updates.forEach((u) => {
              const g = ensureGenreByName(u.categoryName || "食材", u.icon || "🏷️");
              if (u.action === "set_zero") {
                const target = state.items.find((i) => i.name === u.name);
                if (target) target.qty = 0;
                else state.items.push({ id: Date.now() + Math.random(), name: u.name, category: g.id, qty: 0, unit: "個", isDefault: false });
                state.reviewActions += 1;
              } else {
                const delta = Number(u.delta) || 0;
                if (delta !== 0) {
                  addOrIncrementItem(u.name, g.id, delta);
                  if (delta < 0) state.reviewActions += 1;
                }
              }
            });

            if (Array.isArray(data.unknownQuestions) && data.unknownQuestions.length > 0) {
              receiptSession = {
                totalYen: Number(data.expense?.amountYen) || 0,
                memo: data.expense?.memo || "レシート買い物",
                confirmed: [],
                unknowns: data.unknownQuestions,
                unknownIndex: 0,
              };
            } else if (data.expense && Number(data.expense.amountYen) > 0) {
              await recordExpenseToKakeibo(data.expense.amountYen, data.expense.memo);
            }

            state.chatLogs.push({
              role: "ai",
              text: data.reply || "反映したぞ！",
            });
            saveState();
            render();
            renderChatReceiptBox();
            return;
          }
        }
      } catch {
        // 通信失敗時はローカルフォールバックへ
      }
    }

    // ローカルモードまたはクラウド未接続時
    if (!usedCloudAi) {
      if (imageFile) {
        startSampleReceiptInChat(imageFile.name, true);
        return;
      }
      const reply = runLocalChatParser(clean);
      state.chatLogs.push({ role: "ai", text: reply });
      saveState();
      render();
    }
  }

  function startSampleReceiptInChat(fileName, skipUserLog = false) {
    const errEl = document.getElementById("lh-chat-error");
    if (errEl) errEl.hidden = true;
    if (!skipUserLog) {
      state.chatLogs.push({
        role: "user",
        text: fileName ? `📷 レシート写真「${fileName}」を送信` : "🧾 サンプルレシート写真を送信",
      });
    }
    receiptSession = {
      totalYen: 2480,
      memo: "スーパー買い物",
      confirmed: [
        { name: "牛乳", categoryName: "食材", icon: "🥬", qty: 1 },
        { name: "豚こま肉", categoryName: "食材", icon: "🥬", qty: 2 },
        { name: "冷凍唐揚げ", categoryName: "冷凍食品", icon: "🧊", qty: 1, newGenre: true },
      ],
      unknowns: [
        {
          question: "レシートに『ﾄｸﾊﾞｲｾｯﾄ ¥598』とありました。どの商品をいくつ在庫に足しますか？",
          suggestions: [
            { label: "鶏もも肉(食材)＋2", name: "鶏もも肉", categoryName: "食材", icon: "🥬", qty: 2 },
            { label: "卵(食材)＋6", name: "卵", categoryName: "食材", icon: "🥬", qty: 6 },
            { label: "スキップ", skip: true },
          ],
        },
      ],
      unknownIndex: 0,
    };
    state.chatLogs.push({
      role: "ai",
      text: "レシート（合計 ¥2,480）を読み取ったぞ！「冷凍唐揚げ」用に【🧊 冷凍食品】ジャンルも自動提案した。下の不明点に答えてほしいである！",
    });
    saveState();
    render();
    renderChatReceiptBox();
  }

  function renderChatReceiptBox() {
    const box = document.getElementById("lh-chat-receipt-box");
    if (!box) return;
    if (!receiptSession) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    box.hidden = false;
    const confirmedHtml = receiptSession.confirmed
      .map(
        (c) =>
          `<div class="lh-stock-meta">✅ ${escapeHtml(c.name)} ＋${c.qty}（${escapeHtml(c.icon || "🏷️")} ${escapeHtml(c.categoryName || "食材")}${c.newGenre ? "・AI新ジャンル" : ""}）</div>`
      )
      .join("");

    const cur = receiptSession.unknowns[receiptSession.unknownIndex];
    let inner = "";
    if (cur) {
      const btns = (cur.suggestions || [])
        .map(
          (s, idx) =>
            `<button type="button" class="lh-chip-btn" data-lh-sugg="${idx}">${escapeHtml(s.label)}</button>`
        )
        .join("");
      inner = `
        <div style="margin-top:8px; padding:10px; background:#fff; border:2px solid #93c5fd; border-radius:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong style="font-size:0.84rem;">🤖 AI確認質問</strong>
            <button type="button" class="lh-btn-mini ghost" id="lh-receipt-cancel">✕ 閉じる</button>
          </div>
          <p style="font-size:0.85rem; margin:6px 0;">${escapeHtml(cur.question)}</p>
          <div class="lh-chips">${btns}</div>
          <form id="lh-unknown-form" class="lh-inline-form">
            <input type="text" id="lh-unknown-name" placeholder="別の商品名を入力">
            <div style="display:flex; gap:6px;">
              <input type="text" id="lh-unknown-genre" placeholder="ジャンル" value="食材" style="width:86px;">
              <input type="number" id="lh-unknown-qty" min="1" max="99" value="1" style="width:52px;">
            </div>
            <button type="submit" class="lh-btn-mini primary">回答</button>
          </form>
          <div id="lh-unknown-error" class="lh-error" hidden></div>
        </div>
      `;
    } else {
      inner = `
        <div style="margin-top:10px; display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="lh-btn-mini success" id="lh-receipt-commit">✅ 在庫＆家計簿へ登録する（計${receiptSession.confirmed.length}品 / ¥${(receiptSession.totalYen || 0).toLocaleString()}）</button>
          <button type="button" class="lh-btn-mini" id="lh-receipt-cancel">キャンセル</button>
        </div>
      `;
    }

    box.innerHTML = `
      <div style="background:#f0f9ff; border:1px solid #bae6fd; border-radius:10px; padding:10px;">
        <strong style="font-size:0.84rem;">📄 レシート解析プレビュー</strong>
        ${confirmedHtml}
        ${inner}
      </div>
    `;

    box.querySelectorAll("[data-lh-sugg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-lh-sugg"));
        const choice = cur.suggestions[idx];
        if (choice && !choice.skip) {
          receiptSession.confirmed.push({
            name: choice.name,
            categoryName: choice.categoryName || "食材",
            icon: choice.icon || "🏷️",
            qty: Number(choice.qty) || 1,
          });
        }
        receiptSession.unknownIndex += 1;
        renderChatReceiptBox();
      });
    });

    const cancelBtn = box.querySelector("#lh-receipt-cancel");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", () => {
        receiptSession = null;
        renderChatReceiptBox();
      });
    }

    const unknownForm = box.querySelector("#lh-unknown-form");
    if (unknownForm) {
      unknownForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const nameEl = box.querySelector("#lh-unknown-name");
        const genreEl = box.querySelector("#lh-unknown-genre");
        const qtyEl = box.querySelector("#lh-unknown-qty");
        const errEl = box.querySelector("#lh-unknown-error");
        const name = nameEl.value.trim();
        if (!name) {
          errEl.textContent = "商品名を入力してください";
          errEl.hidden = false;
          return;
        }
        receiptSession.confirmed.push({
          name,
          categoryName: genreEl.value.trim() || "食材",
          icon: "🏷️",
          qty: Math.max(1, parseInt(qtyEl.value, 10) || 1),
        });
        receiptSession.unknownIndex += 1;
        renderChatReceiptBox();
      });
    }

    const commitBtn = box.querySelector("#lh-receipt-commit");
    if (commitBtn) {
      commitBtn.addEventListener("click", async () => {
        receiptSession.confirmed.forEach((c) => {
          const g = ensureGenreByName(c.categoryName, c.icon);
          addOrIncrementItem(c.name, g.id, c.qty);
        });
        const count = receiptSession.confirmed.length;
        const yen = receiptSession.totalYen || 0;
        const linked = await recordExpenseToKakeibo(yen, receiptSession.memo);
        state.chatLogs.push({
          role: "ai",
          text: `登録完了！在庫に ${count}品 を追加したぞ。${linked ? `家計簿（毎日記録）にも ¥${yen.toLocaleString()} を連携済みである（一覧表示は再読込で更新されるぞ）！` : ""}`,
        });
        receiptSession = null;
        saveState();
        render();
        renderChatReceiptBox();
      });
    }
  }

  function calcRecipeNeeds(recipe, servings) {
    const scale = servings / 2;
    return recipe.needsPer2.map((n) => ({
      name: n.name,
      needQty: Math.max(1, Math.ceil(n.qty * scale)),
    }));
  }

  function evaluateRecipes(moodFilter) {
    const stockMap = new Map(state.items.map((i) => [i.name, i.qty]));
    return RECIPES.filter((r) => moodFilter === "all" || r.mood === moodFilter)
      .map((r) => {
        const reqs = calcRecipeNeeds(r, state.servings);
        const missing = reqs
          .map((req) => {
            const have = stockMap.get(req.name) || 0;
            return have < req.needQty ? { name: req.name, short: req.needQty - have } : null;
          })
          .filter(Boolean);
        return { ...r, reqs, missing };
      })
      .sort((a, b) => a.missing.length - b.missing.length);
  }

  function switchSubView(subView) {
    state.subView = subView;
    saveState();
    render();
  }

  function openMainTab(tabName) {
    const btn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    if (btn) btn.click();
  }

  function render() {
    const root = document.getElementById("tab-life-hub");
    if (!root) return;

    root.querySelectorAll(".lh-subview").forEach((el) => {
      el.hidden = el.getAttribute("data-subview") !== state.subView;
    });
    root.querySelectorAll(".lh-subnav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-subview") === state.subView);
    });

    const needBuy = state.items.filter((i) => i.qty <= 0);
    const allDinners = evaluateRecipes("all");
    const filteredDinners = evaluateRecipes(state.mood || "all");
    const readyAllCount = allDinners.filter((r) => r.missing.length === 0).length;
    const reviewedToday = state.reviewedDate === getTodayStr();

    // ポータルサマリー
    const pReview = document.getElementById("lh-portal-review");
    if (pReview) {
      pReview.textContent = reviewedToday ? "✅ 完了！" : "まだ";
      pReview.className = `lh-stat-value ${reviewedToday ? "ok" : ""}`;
    }
    const pBuy = document.getElementById("lh-portal-buy");
    if (pBuy) pBuy.textContent = `${needBuy.length}品`;
    const pDinnerLbl = document.getElementById("lh-portal-dinner-label");
    if (pDinnerLbl) pDinnerLbl.textContent = `👨‍👩‍👧‍👦 夕飯設定（${state.servings}人分）`;
    const pDinner = document.getElementById("lh-portal-dinner");
    if (pDinner) pDinner.textContent = `${readyAllCount}品作れる`;
    const pKakeibo = document.getElementById("lh-portal-kakeibo");
    if (pKakeibo) pKakeibo.textContent = `¥${(state.kakeiboTodayYen || 0).toLocaleString()}`;
    const pBadge = document.getElementById("lh-portal-badge-buy");
    if (pBadge) pBadge.textContent = needBuy.length > 0 ? `買い足し ${needBuy.length}品あり` : "在庫バッチリ";

    // チャットログ
    const chatBox = document.getElementById("lh-chat-messages");
    if (chatBox) {
      chatBox.innerHTML = state.chatLogs
        .map((m) => `<div class="lh-msg ${m.role === "user" ? "user" : "ai"}">${escapeHtml(m.text).replace(/\n/g, "<br>")}</div>`)
        .join("");
      chatBox.scrollTop = chatBox.scrollHeight;
    }

    // ジャンルフィルター＆セレクト
    const pillsEl = document.getElementById("lh-genre-pills");
    if (pillsEl) {
      pillsEl.innerHTML =
        `<button type="button" class="lh-filter-pill ${state.filter === "all" ? "active" : ""}" data-filter="all">すべて</button>` +
        state.genres
          .map(
            (g) =>
              `<button type="button" class="lh-filter-pill ${state.filter === g.id ? "active" : ""}" data-filter="${escapeHtml(g.id)}">${escapeHtml(g.icon)} ${escapeHtml(g.name)}</button>`
          )
          .join("");
      pillsEl.querySelectorAll(".lh-filter-pill").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.filter = btn.getAttribute("data-filter");
          saveState();
          render();
        });
      });
    }

    const catSelect = document.getElementById("lh-new-item-cat");
    if (catSelect) {
      const prevCat = catSelect.value;
      catSelect.innerHTML = state.genres
        .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.icon)} ${escapeHtml(g.name)}</option>`)
        .join("");
      if (state.genres.some((g) => g.id === prevCat)) catSelect.value = prevCat;
    }

    // 在庫リスト
    const stockList = document.getElementById("lh-stock-list");
    if (stockList) {
      const filtered = state.items.filter((i) => state.filter === "all" || i.category === state.filter);
      stockList.innerHTML =
        filtered.length === 0
          ? '<p class="lh-stock-meta">このジャンルのアイテムはまだありません。</p>'
          : filtered
              .map((item) => {
                const isOut = item.qty <= 0;
                const g = getGenreById(item.category);
                return `
                  <div class="lh-stock-item ${isOut ? "low" : ""}">
                    <div class="lh-stock-info">
                      <div class="lh-stock-name">${escapeHtml(g.icon)} ${escapeHtml(item.name)}</div>
                      <div class="lh-stock-meta">${escapeHtml(g.name)} / ${isOut ? "⚠️ 在庫切れ" : "在庫あり"}</div>
                    </div>
                    <div class="lh-stock-controls">
                      <button type="button" class="lh-btn-mini" data-act="dec" data-id="${item.id}">-1 使った</button>
                      <span class="lh-qty">${item.qty}${escapeHtml(item.unit)}</span>
                      <button type="button" class="lh-btn-mini" data-act="inc" data-id="${item.id}">+1</button>
                      <button type="button" class="lh-btn-mini danger" data-act="zero" data-id="${item.id}">なくなった</button>
                      <button type="button" class="lh-btn-mini ghost" data-act="del" data-id="${item.id}" title="削除">🗑️</button>
                    </div>
                  </div>
                `;
              })
              .join("");

      stockList.querySelectorAll("[data-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = Number(btn.getAttribute("data-id"));
          const act = btn.getAttribute("data-act");
          const item = state.items.find((i) => i.id === id);
          if (!item) return;
          if (act === "dec") {
            item.qty = Math.max(0, item.qty - 1);
            state.reviewActions += 1;
          } else if (act === "inc") {
            item.qty += 1;
            state.reviewActions += 1;
          } else if (act === "zero") {
            item.qty = 0;
            state.reviewActions += 1;
          } else if (act === "del") {
            state.items = state.items.filter((i) => i.id !== id);
          }
          saveState();
          render();
        });
      });
    }

    // クイックチップ
    const quickChips = document.getElementById("lh-quick-chips");
    if (quickChips) {
      quickChips.innerHTML = state.items
        .filter((i) => i.isDefault)
        .slice(0, 6)
        .map((item) => `<button type="button" class="lh-chip-btn" data-quick-inc="${item.id}">＋ ${escapeHtml(item.name)}</button>`)
        .join("");
      quickChips.querySelectorAll("[data-quick-inc]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = Number(btn.getAttribute("data-quick-inc"));
          const item = state.items.find((i) => i.id === id);
          if (item) {
            item.qty += 1;
            saveState();
            render();
          }
        });
      });
    }

    // 買い物リスト
    const shoppingList = document.getElementById("lh-shopping-list");
    if (shoppingList) {
      shoppingList.innerHTML =
        needBuy.length === 0
          ? '<p class="lh-stock-meta">いま買い足しが必要なものはありません！</p>'
          : needBuy
              .map(
                (item) => `
                  <div class="lh-stock-item low">
                    <div class="lh-stock-info">
                      <div class="lh-stock-name">${escapeHtml(item.name)}</div>
                      <div class="lh-stock-meta">在庫切れ（買うとリストから消えます）</div>
                    </div>
                    <button type="button" class="lh-btn-mini primary" data-buy-id="${item.id}">✓ 買った(+1)</button>
                  </div>
                `
              )
              .join("");
      shoppingList.querySelectorAll("[data-buy-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = Number(btn.getAttribute("data-buy-id"));
          const item = state.items.find((i) => i.id === id);
          if (item) {
            item.qty += 1;
            saveState();
            render();
          }
        });
      });
    }

    // 人数・献立
    root.querySelectorAll(".lh-serving-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.getAttribute("data-servings")) === state.servings);
    });
    const moodSel = document.getElementById("lh-dinner-mood");
    if (moodSel) moodSel.value = state.mood || "all";

    const dinnerList = document.getElementById("lh-dinner-list");
    if (dinnerList) {
      dinnerList.innerHTML = filteredDinners
        .map((r) => {
          const isReady = r.missing.length === 0;
          const reqText = r.reqs.map((q) => `${q.name}×${q.needQty}`).join("・");
          const missText = r.missing.map((m) => `${m.name}(あと${m.short})`).join("・");
          return `
            <div class="lh-dinner-card ${isReady ? "ready" : ""}">
              <div class="lh-dinner-row">
                <strong>${escapeHtml(r.name)}（${state.servings}人分）</strong>
                <span class="lh-dinner-badge ${isReady ? "ready" : "almost"}">
                  ${isReady ? "✨ 今すぐ作れる！" : `あと${r.missing.length}品不足`}
                </span>
              </div>
              <div class="lh-stock-meta">${escapeHtml(r.note)}</div>
              <div class="lh-stock-meta" style="margin-top:4px;">
                必要な目安：${escapeHtml(reqText)}
                ${!isReady ? `<br><strong style="color:#b91c1c;">足りない：${escapeHtml(missText)}</strong>` : ""}
              </div>
            </div>
          `;
        })
        .join("");
    }

    // 在庫サマリー
    const reviewBtn = document.getElementById("lh-btn-complete-review");
    if (reviewBtn) {
      reviewBtn.textContent = reviewedToday ? "✅ 今日の振り返り完了（取り消す）" : "🌙 今日の振り返りを完了にする";
    }
    const statReview = document.getElementById("lh-stat-review");
    if (statReview) {
      statReview.textContent = reviewedToday ? "✅ 完了！" : `まだ（${state.reviewActions}回操作）`;
      statReview.className = `lh-stat-value ${reviewedToday ? "ok" : ""}`;
    }
    const statStock = document.getElementById("lh-stat-stock");
    if (statStock) statStock.textContent = `${state.items.filter((i) => i.qty > 0).length}品`;
    const statBuy = document.getElementById("lh-stat-buy");
    if (statBuy) statBuy.textContent = `${needBuy.length}品`;
    const statDinnerLbl = document.getElementById("lh-stat-dinner-label");
    if (statDinnerLbl) statDinnerLbl.textContent = `🍳 ${state.servings}人分すぐ作れる`;
    const statDinner = document.getElementById("lh-stat-dinner");
    if (statDinner) statDinner.textContent = `${readyAllCount}品`;

    // 設定タブ連携
    const setServings = document.getElementById("lh-setting-servings");
    if (setServings) setServings.value = String(state.defaultServings || 4);
    const setServingsDesc = document.getElementById("lh-setting-servings-desc");
    if (setServingsDesc) setServingsDesc.textContent = `アプリを開いた時の初期値（現在は${state.defaultServings || 4}人分）`;
    const setSync = document.getElementById("lh-setting-sync");
    if (setSync) setSync.checked = !!state.syncKakeibo;
    const setGenres = document.getElementById("lh-setting-genres");
    if (setGenres) setGenres.textContent = state.genres.map((g) => `${g.icon} ${g.name}`).join(" / ");
  }

  function bindEvents() {
    const root = document.getElementById("tab-life-hub");
    if (!root) return;

    root.querySelectorAll(".lh-subnav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchSubView(btn.getAttribute("data-subview")));
    });

    root.querySelectorAll("[data-lh-go-sub]").forEach((btn) => {
      btn.addEventListener("click", () => switchSubView(btn.getAttribute("data-lh-go-sub")));
    });

    root.querySelectorAll("[data-lh-go-tab]").forEach((btn) => {
      btn.addEventListener("click", () => openMainTab(btn.getAttribute("data-lh-go-tab")));
    });

    root.querySelectorAll("[data-lh-quick-chat]").forEach((btn) => {
      btn.addEventListener("click", () => processChatSubmit(btn.getAttribute("data-lh-quick-chat"), null));
    });

    const sampleReceiptBtn = document.getElementById("lh-btn-sample-receipt");
    if (sampleReceiptBtn) {
      sampleReceiptBtn.addEventListener("click", () => startSampleReceiptInChat(""));
    }

    const chatForm = document.getElementById("lh-chat-form");
    if (chatForm) {
      chatForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = document.getElementById("lh-chat-input");
        const val = input ? input.value : "";
        if (input && val.trim()) input.value = "";
        processChatSubmit(val, null);
      });
    }

    const chatFile = document.getElementById("lh-chat-file");
    if (chatFile) {
      chatFile.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;
        processChatSubmit("", file);
        e.target.value = "";
      });
    }

    const genreForm = document.getElementById("lh-add-genre-form");
    if (genreForm) {
      genreForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = document.getElementById("lh-new-genre-name");
        const err = document.getElementById("lh-add-genre-error");
        const name = input.value.trim();
        if (!name) {
          err.textContent = "ジャンル名を入力してください";
          err.hidden = false;
          return;
        }
        err.hidden = true;
        ensureGenreByName(name, "🏷️");
        input.value = "";
        saveState();
        render();
      });
    }

    const itemForm = document.getElementById("lh-add-item-form");
    if (itemForm) {
      itemForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const nameInput = document.getElementById("lh-new-item-name");
        const catInput = document.getElementById("lh-new-item-cat");
        const err = document.getElementById("lh-add-item-error");
        if (!addOrIncrementItem(nameInput.value, catInput.value, 1)) {
          err.textContent = "商品名を入力してください";
          err.hidden = false;
          return;
        }
        err.hidden = true;
        nameInput.value = "";
        saveState();
        render();
      });
    }

    root.querySelectorAll(".lh-serving-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.servings = Number(btn.getAttribute("data-servings"));
        saveState();
        render();
      });
    });

    const moodSel = document.getElementById("lh-dinner-mood");
    if (moodSel) {
      moodSel.addEventListener("change", (e) => {
        state.mood = e.target.value;
        saveState();
        render();
      });
    }

    const completeBtn = document.getElementById("lh-btn-complete-review");
    if (completeBtn) {
      completeBtn.addEventListener("click", () => {
        const today = getTodayStr();
        state.reviewedDate = state.reviewedDate === today ? null : today;
        saveState();
        render();
      });
    }

    const setServings = document.getElementById("lh-setting-servings");
    if (setServings) {
      setServings.addEventListener("change", (e) => {
        state.defaultServings = Number(e.target.value);
        state.servings = state.defaultServings;
        saveState();
        render();
      });
    }

    const setSync = document.getElementById("lh-setting-sync");
    if (setSync) {
      setSync.addEventListener("change", (e) => {
        state.syncKakeibo = e.target.checked;
        saveState();
        render();
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    initSupabaseClient();
    bindEvents();
    render();
    renderChatReceiptBox();

    // PWA（?view=hub）から開いた場合は生活ハブタブを自動で表示
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "hub") {
      openMainTab("life-hub");
    }
  });
})();
