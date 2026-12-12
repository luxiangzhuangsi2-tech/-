/**
 * ペンしろうの毎日IT・Git修行道場 - UIコントローラ
 * 既存アプリ（index.html）の #dojo-app-mount にマウントして動作する。
 * window.alert / window.confirm は使用せず、トースト通知とインライン確認UIで完結する。
 */
(function () {
  "use strict";

  const GEMINI_KEY_STORAGE = "penshirou_dojo_gemini_key";

  const PENSHIROU_SVG = `
    <svg viewBox="0 0 80 80" width="48" height="48" aria-label="ペンしろうアイコン" role="img">
      <!-- ちょんまげ -->
      <path d="M36 13 C34 5, 46 3, 48 11 C46 15, 42 15, 36 13 Z" fill="#0f172a"/>
      <rect x="36" y="13" width="8" height="4" rx="2" fill="#f59e0b"/>
      <!-- 体 -->
      <ellipse cx="40" cy="48" rx="25" ry="26" fill="#0f172a"/>
      <ellipse cx="40" cy="52" rx="17" ry="19" fill="#f8fafc"/>
      <!-- 羽（手） -->
      <ellipse cx="14" cy="49" rx="6" ry="12" transform="rotate(18 14 49)" fill="#0f172a"/>
      <ellipse cx="66" cy="49" rx="6" ry="12" transform="rotate(-18 66 49)" fill="#0f172a"/>
      <!-- 赤い鉢巻 -->
      <path d="M18 28 Q40 22 62 28 L61 34 Q40 28 19 34 Z" fill="#dc2626"/>
      <circle cx="40" cy="29" r="4" fill="#fbbf24"/>
      <!-- 目とほっぺ -->
      <circle cx="31" cy="40" r="3.5" fill="#0f172a"/>
      <circle cx="49" cy="40" r="3.5" fill="#0f172a"/>
      <circle cx="32" cy="39" r="1.2" fill="#ffffff"/>
      <circle cx="50" cy="39" r="1.2" fill="#ffffff"/>
      <ellipse cx="24" cy="45" rx="3.2" ry="2" fill="#fda4af"/>
      <ellipse cx="56" cy="45" rx="3.2" ry="2" fill="#fda4af"/>
      <!-- くちばし -->
      <polygon points="35,43 45,43 40,50" fill="#f59e0b"/>
      <!-- 足 -->
      <ellipse cx="31" cy="73" rx="6" ry="3.2" fill="#f59e0b"/>
      <ellipse cx="49" cy="73" rx="6" ry="3.2" fill="#f59e0b"/>
    </svg>
  `;

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg, isError) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add("show");
    toast.style.background = isError ? "#991b1b" : "#0f172a";
    clearTimeout(toast._dojoTimer);
    toast._dojoTimer = setTimeout(function () {
      toast.classList.remove("show");
      toast.style.background = "";
    }, 2800);
  }

  function initDojo() {
    const mount = document.getElementById("dojo-app-mount");
    if (!mount || !window.DojoLogic || !window.DojoBank) return;

    const Logic = window.DojoLogic;
    const Bank = window.DojoBank;
    const repo = Logic.createDojoRepository();

    let state = repo.load();
    const today = Logic.getTodayDateStr();
    if (!state || !Array.isArray(state.questions) || state.questions.length === 0) {
      const initialQuestions = Logic.generateDailyTriplet({
        date: today,
        existingQuestions: [],
        records: [],
        bank: Bank,
      });
      state = {
        currentDate: today,
        questions: initialQuestions,
        records: [],
      };
      repo.save(state);
    }

    // UIローカル状態
    const ui = {
      subTab: "quiz", // "quiz" | "history" | "settings"
      qType: "git", // "git" | "it" | "en"
      showHint: false,
      retryMode: false,
      speechOverride: "",
      weakOnlyFilter: true,
      confirmResetOpen: false,
      importDraft: "",
      isGenerating: false,
    };

    function persist() {
      repo.save(state);
    }

    function getDatesList() {
      const set = new Set();
      state.questions.forEach(function (q) {
        if (q && q.date) set.add(q.date);
      });
      if (state.currentDate) set.add(state.currentDate);
      return Array.from(set).sort().reverse();
    }

    function ensureDateQuestions(dateStr) {
      const hasForDate = state.questions.some(function (q) {
        return q.date === dateStr;
      });
      if (!hasForDate) {
        const added = Logic.generateDailyTriplet({
          date: dateStr,
          existingQuestions: state.questions,
          records: state.records,
          bank: Bank,
        });
        state.questions = state.questions.concat(added);
        persist();
      }
    }

    function getQuestionsForDate(dateStr) {
      ensureDateQuestions(dateStr);
      return state.questions.filter(function (q) {
        return q.date === dateStr;
      });
    }

    function getRecordById(qId) {
      return state.records.find(function (r) {
        return r.id === qId;
      });
    }

    function getSpeechText(dayQuestions) {
      if (ui.speechOverride) return ui.speechOverride;
      if (ui.subTab === "history") {
        const stats = Logic.computeStats(state.records);
        return `これまでの修行は通算 ${stats.totalAnswered} 問（正答率 ${stats.accuracyRate}%）であるぞ！苦手な問題は復習ボタンで再挑戦だ！`;
      }
      if (ui.subTab === "settings") {
        return "新しい3問の追加や、スマホ⇔PC間のデータ引越し（PENSHIROU_V3）ができるでござる！";
      }
      const doneCount = dayQuestions.filter(function (q) {
        return Boolean(getRecordById(q.id));
      }).length;
      if (doneCount === 3) {
        return "本日の3問すべて完了であるぞ！天晴れでござる！下の「学習履歴」や「新しい3問を追加」も試してみるのだ！";
      }
      const currentQ = dayQuestions.find(function (q) {
        return q.type === ui.qType;
      });
      const rec = currentQ ? getRecordById(currentQ.id) : null;
      if (rec && !ui.retryMode) {
        return rec.correct
          ? "見事正解である！自信度と一言メモを残して、次の問題へ進むでござる！"
          : "惜しかったでござる！解説の【事実】を読んで「あやしい」を記録すれば、また復習に出すぞ！";
      }
      return "拙者、ペンしろうである！ヨットやごまつぶ達と一緒に、今日の3問を修行するぞー！";
    }

    function renderHero(dayQuestions) {
      const dates = getDatesList();
      const doneCount = dayQuestions.filter(function (q) {
        return Boolean(getRecordById(q.id));
      }).length;
      const isAllDone = doneCount === 3;
      const dateOptions = dates
        .map(function (d) {
          return `<option value="${escapeHtml(d)}" ${d === state.currentDate ? "selected" : ""}>📅 ${escapeHtml(d)}</option>`;
        })
        .join("");

      return `
        <div class="dojo-hero">
          <div class="dojo-hero-top">
            <div class="dojo-brand">
              <div class="dojo-avatar-wrap">${PENSHIROU_SVG}</div>
              <div>
                <div class="dojo-title">ペンしろうの毎日IT・Git修行道場</div>
                <div class="dojo-meta-row">
                  <select id="dojo-date-select" class="dojo-date-select" aria-label="学習日を選択">
                    ${dateOptions}
                  </select>
                  <span class="dojo-progress-pill ${isAllDone ? "complete" : ""}" id="dojo-today-badge">
                    本日 ${doneCount} / 3 問
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div class="dojo-speech" id="dojo-speech-box">
            🐧「${escapeHtml(getSpeechText(dayQuestions))}」
          </div>
        </div>
      `;
    }

    function renderSubNav() {
      return `
        <nav class="dojo-subnav" aria-label="修行道場メニュー">
          <button type="button" class="dojo-subnav-btn ${ui.subTab === "quiz" ? "active" : ""}" data-dojo-subtab="quiz">
            <span>⚔️</span><span>今日の3問</span>
          </button>
          <button type="button" class="dojo-subnav-btn ${ui.subTab === "history" ? "active" : ""}" data-dojo-subtab="history">
            <span>📊</span><span>学習履歴・正答率</span>
          </button>
          <button type="button" class="dojo-subnav-btn ${ui.subTab === "settings" ? "active" : ""}" data-dojo-subtab="settings">
            <span>🚚</span><span>引越し・設定</span>
          </button>
        </nav>
      `;
    }

    function renderQuizView(dayQuestions) {
      const tabDefs = [
        { type: "git", label: "🌿 第1問: Git" },
        { type: "it", label: "💻 第2問: IT用語" },
        { type: "en", label: "🔤 第3問: 英単語" },
      ];

      const tabsHtml = tabDefs
        .map(function (t) {
          const q = dayQuestions.find(function (item) {
            return item.type === t.type;
          });
          const rec = q ? getRecordById(q.id) : null;
          let badge = "";
          if (rec) {
            badge = `<span class="dojo-q-done-badge ${rec.correct ? "" : "wrong"}">${rec.correct ? "済 ○" : "済 △"}</span>`;
          }
          return `
            <button type="button" class="dojo-q-tab ${ui.qType === t.type ? "active" : ""}" data-dojo-qtype="${t.type}">
              <span>${t.label}</span>
              ${badge}
            </button>
          `;
        })
        .join("");

      const currentQ =
        dayQuestions.find(function (q) {
          return q.type === ui.qType;
        }) || dayQuestions[0];

      if (!currentQ) {
        return `<div class="dojo-card">問題が見つかりませんでした。</div>`;
      }

      const rec = ui.retryMode ? null : getRecordById(currentQ.id);
      const numLabels = ["①", "②", "③", "④"];

      const choicesHtml = currentQ.choices
        .map(function (choiceText, idx) {
          let cls = "dojo-choice-btn";
          if (rec) {
            if (idx === currentQ.answer) cls += " correct";
            else if (idx === rec.selectedIdx && !rec.correct) cls += " wrong";
          }
          return `
            <button type="button" class="${cls}" data-dojo-choice="${idx}" ${rec ? "disabled" : ""}>
              <span class="dojo-choice-num">${numLabels[idx]}</span>
              <span>${escapeHtml(choiceText)}</span>
            </button>
          `;
        })
        .join("");

      const hintHtml = !rec
        ? `
          <div class="dojo-hint-wrap">
            <button type="button" class="dojo-hint-btn" id="dojo-toggle-hint">
              💡 ${ui.showHint ? "ヒントを閉じる" : "ペンしろうのヒントを見る"}
            </button>
            ${ui.showHint ? `<div class="dojo-hint-body">${escapeHtml(currentQ.hint)}</div>` : ""}
          </div>
        `
        : "";

      let feedbackHtml = "";
      if (rec) {
        const nextTypeMap = { git: "it", it: "en", en: null };
        const nextType = nextTypeMap[currentQ.type];
        const nextBtnText = nextType
          ? nextType === "it"
            ? "次へ進む（第2問: IT用語）▶"
            : "次へ進む（第3問: 英単語）▶"
          : "📊 今日の学習結果を見る";

        feedbackHtml = `
          <div class="dojo-feedback">
            <div class="dojo-result-banner ${rec.correct ? "ok" : "ng"}">
              ${rec.correct ? "🎉 正解！天晴れでござる！" : `💦 惜しい！正解は「${numLabels[currentQ.answer]} ${escapeHtml(currentQ.choices[currentQ.answer])}」であるぞ！`}
            </div>
            <div class="dojo-explanation">
              <div>${escapeHtml(currentQ.explanation)}</div>
              ${
                currentQ.source && /^https?:\/\//i.test(String(currentQ.source).trim())
                  ? `<a class="dojo-source-link" href="${escapeHtml(String(currentQ.source).trim())}" target="_blank" rel="noopener noreferrer">📖 参考ソース: ${escapeHtml(String(currentQ.source).trim())}</a>`
                  : ""
              }
            </div>

            <div style="font-size:0.82rem; font-weight:700; color:#334155;">自信度を記録（復習の出題頻度に反映されます）</div>
            <div class="dojo-confidence-row">
              <button type="button" class="dojo-conf-btn ${rec.confidence === 1 ? "active" : ""}" data-dojo-conf="1">1: 😰 あやしい</button>
              <button type="button" class="dojo-conf-btn ${rec.confidence === 2 ? "active" : ""}" data-dojo-conf="2">2: 🤔 まあまあ</button>
              <button type="button" class="dojo-conf-btn ${rec.confidence === 3 ? "active" : ""}" data-dojo-conf="3">3: 😎 ばっちり</button>
            </div>

            <div class="dojo-note-row">
              <input type="text" id="dojo-note-input" class="dojo-note-input" value="${escapeHtml(rec.note || "")}" placeholder="一言メモ（覚え方や疑問点：例 blameの意味？）">
              <button type="button" class="btn btn-primary" id="dojo-save-note">保存</button>
            </div>

            <button type="button" class="dojo-next-btn" id="dojo-next-btn" data-next-type="${nextType || ""}">
              ${nextBtnText}
            </button>
          </div>
        `;
      }

      return `
        <div class="dojo-q-tabs">${tabsHtml}</div>
        <div class="dojo-card">
          <div class="dojo-card-badges">
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <span class="dojo-badge">${escapeHtml(currentQ.topicLabel)}</span>
              ${currentQ.isReview ? `<span class="dojo-badge review">🔁 弱点復習</span>` : ""}
            </div>
            <span style="font-size:0.78rem; color:#64748b; font-weight:700;">${escapeHtml(currentQ.date)}</span>
          </div>

          <h3 class="dojo-question-title">${escapeHtml(currentQ.title)}</h3>
          <div class="dojo-case-box">${escapeHtml(currentQ.body)}</div>
          ${currentQ.code ? `<pre class="dojo-code-block"><code>${escapeHtml(currentQ.code)}</code></pre>` : ""}
          ${hintHtml}
          <div class="dojo-choices">${choicesHtml}</div>
          ${feedbackHtml}
        </div>
      `;
    }

    function renderHistoryView() {
      const stats = Logic.computeStats(state.records);
      const gitSteps = Logic.computeGitProgress(state.records);
      const weakList = Logic.getWeaknessRecords(state.records);
      const timeline = ui.weakOnlyFilter
        ? weakList
        : state.records.slice().sort(function (a, b) {
            return String(b.updatedAt || b.date).localeCompare(String(a.updatedAt || a.date));
          });

      const stepsHtml = gitSteps
        .map(function (s) {
          return `
            <div class="dojo-step-item">
              <div class="dojo-step-head">
                <span>${escapeHtml(s.label)}（${escapeHtml(s.desc)}）</span>
                <span>${s.mastered}/${s.answered}問 (${s.pct}%)</span>
              </div>
              <div class="dojo-bar-track">
                <div class="dojo-bar-fill" style="width:${s.pct}%"></div>
              </div>
            </div>
          `;
        })
        .join("");

      const historyHtml =
        timeline.length === 0
          ? `<p style="font-size:0.86rem; color:#64748b;">${ui.weakOnlyFilter ? "現在、要復習（不正解・自信度1）の問題はありません！素晴らしいでござる！" : "まだ解答履歴がありません。「今日の3問」から始めてみよう！"}</p>`
          : timeline
              .map(function (r) {
                const confLabel = r.confidence === 1 ? "😰 あやしい" : r.confidence === 2 ? "🤔 まあまあ" : "😎 ばっちり";
                return `
                  <div class="dojo-history-item">
                    <div class="dojo-history-main">
                      <div class="dojo-history-meta">
                        <span>${escapeHtml(r.date)}</span>
                        <span>・${escapeHtml(r.topicLabel)}</span>
                        <span>・${r.correct ? "✅ 正解" : "❌ 不正解"}</span>
                        <span>・${confLabel}</span>
                      </div>
                      <div class="dojo-history-title">${escapeHtml(r.title)}</div>
                      ${r.note ? `<div class="dojo-history-note">📝 ${escapeHtml(r.note)}</div>` : ""}
                    </div>
                    <button type="button" class="btn btn-sm btn-outline" data-dojo-jump="${escapeHtml(r.id)}">
                      ${!r.correct || r.confidence === 1 ? "再挑戦" : "開く"}
                    </button>
                  </div>
                `;
              })
              .join("");

      return `
        <div class="dojo-kpi-grid">
          <div class="dojo-kpi">
            <div class="dojo-kpi-label">通算解答数</div>
            <div class="dojo-kpi-val">${stats.totalAnswered}<span style="font-size:0.75rem;"> 問</span></div>
          </div>
          <div class="dojo-kpi">
            <div class="dojo-kpi-label">通算正答率</div>
            <div class="dojo-kpi-val accent">${stats.accuracyRate}<span style="font-size:0.75rem;"> %</span></div>
          </div>
          <div class="dojo-kpi">
            <div class="dojo-kpi-label">連続学習日数</div>
            <div class="dojo-kpi-val streak">${stats.streakDays}<span style="font-size:0.75rem;"> 日</span></div>
          </div>
        </div>

        <div class="dojo-card">
          <h3 style="font-size:0.98rem; margin-bottom:10px; color:#0f172a;">🌿 Gitカリキュラム進捗（全10ステップ）</h3>
          <div class="dojo-step-list">${stepsHtml}</div>
        </div>

        <div class="dojo-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
            <h3 style="font-size:0.98rem; color:#0f172a;">
              ${ui.weakOnlyFilter ? `🔥 弱点・復習ピックアップ (${weakList.length}件)` : `📜 学習履歴タイムライン (${state.records.length}件)`}
            </h3>
            <button type="button" class="btn btn-sm btn-outline" id="dojo-toggle-filter">
              ${ui.weakOnlyFilter ? "全履歴を表示" : "弱点のみ表示"}
            </button>
          </div>
          <div class="dojo-history-list">${historyHtml}</div>
        </div>
      `;
    }

    function renderSettingsView() {
      const exportStr = Logic.exportDojoPayload(state);
      const savedApiKey = (window.localStorage && localStorage.getItem(GEMINI_KEY_STORAGE)) || "";

      return `
        <div class="dojo-card">
          <h3 style="font-size:0.98rem; margin-bottom:6px; color:#0f172a;">✨ 新問題3問の自動生成</h3>
          <p style="font-size:0.84rem; color:#475569; margin-bottom:10px;">
            過去の出題履歴や弱点（不正解・自信度1）を考慮して、新しい3問（Git・IT用語・英単語）を翌日分として追加します。
          </p>
          <div style="margin-bottom:10px;">
            <label for="dojo-gemini-key" style="display:block; font-size:0.78rem; font-weight:700; color:#475569; margin-bottom:4px;">
              Gemini APIキー（任意・空欄なら内蔵62問バンクから自動出題）
            </label>
            <input type="password" id="dojo-gemini-key" class="dojo-note-input" style="width:100%;" value="${escapeHtml(savedApiKey)}" placeholder="AIza...（任意）">
          </div>
          <button type="button" class="btn btn-primary" id="dojo-add-questions" ${ui.isGenerating ? "disabled" : ""}>
            ${ui.isGenerating ? "生成中でござる..." : "⚔️ 新しい3問を追加する"}
          </button>
        </div>

        <div class="dojo-card">
          <h3 style="font-size:0.98rem; margin-bottom:6px; color:#0f172a;">🚚 データ引き継ぎ（エクスポート / インポート）</h3>
          <p style="font-size:0.84rem; color:#475569; margin-bottom:8px;">
            スマホとPC間で問題データと学習履歴を引き継げます（<code>PENSHIROU_V3:</code> 形式）。
          </p>
          <textarea id="dojo-export-box" class="dojo-textarea" readonly aria-label="エクスポート用文字列">${escapeHtml(exportStr)}</textarea>
          <div class="dojo-btn-row" style="margin-bottom:14px;">
            <button type="button" class="btn btn-primary" id="dojo-copy-export">📋 引き継ぎ文字列をコピー</button>
          </div>

          <label for="dojo-import-box" style="display:block; font-size:0.82rem; font-weight:700; color:#334155; margin-bottom:4px;">
            貼り付けて読み込む（インポート）
          </label>
          <textarea id="dojo-import-box" class="dojo-textarea" placeholder="ここに PENSHIROU_V3:... を貼り付け">${escapeHtml(ui.importDraft)}</textarea>
          <div class="dojo-btn-row">
            <button type="button" class="btn btn-primary" id="dojo-import-merge">🤝 履歴を合体して読み込む</button>
            <button type="button" class="btn btn-outline" id="dojo-import-overwrite">🔄 すべて上書きする</button>
          </div>
        </div>

        <div class="dojo-card">
          <h3 style="font-size:0.98rem; margin-bottom:6px; color:#991b1b;">⚠️ 学習データのリセット</h3>
          <p style="font-size:0.84rem; color:#475569; margin-bottom:10px;">
            道場の学習履歴・メモをすべて消去して初期状態に戻します。
          </p>
          ${
            !ui.confirmResetOpen
              ? `<button type="button" class="btn btn-danger-outline" id="dojo-reset-ask">学習データを初期化する</button>`
              : `<div class="dojo-inline-confirm">
                  <div style="font-weight:700; margin-bottom:8px;">本当にすべての学習履歴を消去しますか？（家計簿データは消えません）</div>
                  <div class="dojo-btn-row">
                    <button type="button" class="btn btn-danger-outline" id="dojo-reset-confirm">はい、初期化する</button>
                    <button type="button" class="btn btn-outline" id="dojo-reset-cancel">キャンセル</button>
                  </div>
                </div>`
          }
        </div>
      `;
    }

    async function handleAddNewQuestions() {
      const dates = getDatesList();
      const latestDate = dates[0] || Logic.getTodayDateStr();
      const nextDate = Logic.addDaysToDateStr(latestDate, 1);
      const apiKeyInput = document.getElementById("dojo-gemini-key");
      const apiKey = apiKeyInput ? apiKeyInput.value.trim() : "";
      if (window.localStorage) {
        if (apiKey) localStorage.setItem(GEMINI_KEY_STORAGE, apiKey);
        else localStorage.removeItem(GEMINI_KEY_STORAGE);
      }

      let generated = null;
      if (apiKey) {
        ui.isGenerating = true;
        ui.speechOverride = "Geminiの知恵を借りて新しい修行問題を作っているでござる…！";
        render();
        try {
          generated = await tryGenerateWithGemini(apiKey, nextDate);
        } catch (err) {
          showToast("Gemini生成に失敗したため内蔵バンクから出題します", true);
        } finally {
          ui.isGenerating = false;
        }
      }

      if (!generated) {
        generated = Logic.generateDailyTriplet({
          date: nextDate,
          existingQuestions: state.questions,
          records: state.records,
          bank: Bank,
        });
      }

      state.questions = state.questions.concat(generated);
      state.currentDate = nextDate;
      ui.subTab = "quiz";
      ui.qType = "git";
      ui.showHint = false;
      ui.retryMode = false;
      ui.speechOverride = `${nextDate} の新しい3問を追加したぞ！さあ修行開始でござる！`;
      persist();
      render();
      showToast(`${nextDate} の3問を追加しました！`);
    }

    async function tryGenerateWithGemini(apiKey, nextDate) {
      const weakTopics = Logic.getWeaknessRecords(state.records)
        .slice(0, 5)
        .map(function (r) {
          return r.topicLabel;
        })
        .join(", ");
      const promptText = `あなたはIT学習アプリ「ペンしろうの毎日IT・Git修行道場」の出題者です。
日付 ${nextDate} 用の3問（git, it, en 各1問）をJSON配列で生成してください。
過去の弱点テーマ: ${weakTopics || "なし"}
各要素のキー: type("git"|"it"|"en"), topic, topicLabel, title, body(ヨット・ごまつぶ・のりまき・ペンしろうが登場するケーススタディ), code(任意), choices(4要素の文字列配列), answer(0), hint, explanation(【事実】から始める), source(公式URL)。
JSON配列のみを出力してください。`;

      const endpoint =
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" +
        encodeURIComponent(apiKey);
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      });
      if (!res.ok) throw new Error("Gemini API error");
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed) || parsed.length < 3) throw new Error("Invalid format");
      return parsed.slice(0, 3).map(function (q) {
        return Logic.shuffleQuestionChoices({
          id: nextDate + "-" + q.type,
          date: nextDate,
          type: q.type,
          topic: q.topic || "general",
          topicLabel: q.topicLabel || "IT修行",
          title: String(q.title || ""),
          body: String(q.body || ""),
          code: q.code ? String(q.code) : undefined,
          choices: q.choices.slice(0, 4).map(String),
          answer: Number(q.answer) || 0,
          hint: String(q.hint || ""),
          explanation: String(q.explanation || ""),
          source: q.source ? String(q.source) : undefined,
        });
      });
    }

    function bindEvents(dayQuestions) {
      const dateSelect = document.getElementById("dojo-date-select");
      if (dateSelect) {
        dateSelect.addEventListener("change", function (e) {
          state.currentDate = e.target.value;
          ui.showHint = false;
          ui.retryMode = false;
          ui.speechOverride = "";
          persist();
          render();
        });
      }

      mount.querySelectorAll("[data-dojo-subtab]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          ui.subTab = btn.getAttribute("data-dojo-subtab");
          ui.speechOverride = "";
          render();
        });
      });

      mount.querySelectorAll("[data-dojo-qtype]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          ui.qType = btn.getAttribute("data-dojo-qtype");
          ui.showHint = false;
          ui.retryMode = false;
          ui.speechOverride = "";
          render();
        });
      });

      const hintBtn = document.getElementById("dojo-toggle-hint");
      if (hintBtn) {
        hintBtn.addEventListener("click", function () {
          ui.showHint = !ui.showHint;
          render();
        });
      }

      const currentQ = dayQuestions.find(function (q) {
        return q.type === ui.qType;
      });

      mount.querySelectorAll("[data-dojo-choice]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (!currentQ) return;
          const idx = Number(btn.getAttribute("data-dojo-choice"));
          const isCorrect = idx === currentQ.answer;
          const existing = getRecordById(currentQ.id);
          const newRec = {
            id: currentQ.id,
            date: currentQ.date,
            type: currentQ.type,
            topic: currentQ.topic,
            topicLabel: currentQ.topicLabel,
            title: currentQ.title,
            selectedIdx: idx,
            correct: isCorrect,
            confidence: isCorrect ? 3 : 1,
            note: existing ? existing.note : "",
            updatedAt: new Date().toISOString(),
          };
          const others = state.records.filter(function (r) {
            return r.id !== currentQ.id;
          });
          state.records = [newRec].concat(others);
          ui.retryMode = false;
          ui.speechOverride = "";
          persist();
          render();
        });
      });

      mount.querySelectorAll("[data-dojo-conf]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (!currentQ) return;
          const conf = Number(btn.getAttribute("data-dojo-conf"));
          const rec = getRecordById(currentQ.id);
          if (!rec) return;
          const noteInput = document.getElementById("dojo-note-input");
          if (noteInput) rec.note = noteInput.value.trim();
          rec.confidence = conf;
          rec.updatedAt = new Date().toISOString();
          persist();
          render();
          showToast("自信度を記録しました");
        });
      });

      const saveNoteBtn = document.getElementById("dojo-save-note");
      if (saveNoteBtn && currentQ) {
        saveNoteBtn.addEventListener("click", function () {
          const input = document.getElementById("dojo-note-input");
          const rec = getRecordById(currentQ.id);
          if (!rec || !input) return;
          rec.note = input.value.trim();
          rec.updatedAt = new Date().toISOString();
          persist();
          showToast("一言メモを保存しました！");
        });
      }

      const nextBtn = document.getElementById("dojo-next-btn");
      if (nextBtn) {
        nextBtn.addEventListener("click", function () {
          const nextType = nextBtn.getAttribute("data-next-type");
          if (nextType) {
            ui.qType = nextType;
            ui.showHint = false;
            ui.retryMode = false;
            ui.speechOverride = "";
          } else {
            ui.subTab = "history";
            ui.speechOverride = "";
          }
          render();
        });
      }

      const filterBtn = document.getElementById("dojo-toggle-filter");
      if (filterBtn) {
        filterBtn.addEventListener("click", function () {
          ui.weakOnlyFilter = !ui.weakOnlyFilter;
          render();
        });
      }

      mount.querySelectorAll("[data-dojo-jump]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const targetId = btn.getAttribute("data-dojo-jump");
          const q = state.questions.find(function (item) {
            return item.id === targetId;
          });
          if (!q) {
            showToast("該当の問題データが見つかりませんでした", true);
            return;
          }
          const rec = getRecordById(targetId);
          state.currentDate = q.date;
          ui.subTab = "quiz";
          ui.qType = q.type;
          ui.showHint = false;
          ui.retryMode = Boolean(rec && (!rec.correct || rec.confidence === 1));
          ui.speechOverride = ui.retryMode
            ? "弱点復習モードであるぞ！もう一度じっくり解いてみるのだ！"
            : "";
          render();
        });
      });

      const addBtn = document.getElementById("dojo-add-questions");
      if (addBtn) {
        addBtn.addEventListener("click", handleAddNewQuestions);
      }

      const copyBtn = document.getElementById("dojo-copy-export");
      if (copyBtn) {
        copyBtn.addEventListener("click", async function () {
          const box = document.getElementById("dojo-export-box");
          const val = box ? box.value : Logic.exportDojoPayload(state);
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              await navigator.clipboard.writeText(val);
            } else if (box) {
              box.select();
              document.execCommand("copy");
            }
            showToast("引き継ぎ文字列をコピーしました！");
          } catch (e) {
            if (box) box.select();
            showToast("テキスト欄を選択しました。手動でコピーしてください");
          }
        });
      }

      const importBox = document.getElementById("dojo-import-box");
      if (importBox) {
        importBox.addEventListener("input", function (e) {
          ui.importDraft = e.target.value;
        });
      }

      function executeImport(mode) {
        const raw = importBox ? importBox.value : ui.importDraft;
        try {
          const imported = Logic.parseDojoPayload(raw);
          state = Logic.mergeDojoState(state, imported, mode);
          ui.importDraft = "";
          ui.subTab = "history";
          ui.speechOverride =
            mode === "merge"
              ? "データを合体して読み込んだでござる！修行の続きを楽しもう！"
              : "データを上書き復元したでござる！";
          persist();
          render();
          showToast(mode === "merge" ? "履歴を合体しました！" : "データを上書きしました！");
        } catch (err) {
          showToast(err.message || "読み込みに失敗しました", true);
        }
      }

      const mergeBtn = document.getElementById("dojo-import-merge");
      if (mergeBtn) {
        mergeBtn.addEventListener("click", function () {
          executeImport("merge");
        });
      }

      const overwriteBtn = document.getElementById("dojo-import-overwrite");
      if (overwriteBtn) {
        overwriteBtn.addEventListener("click", function () {
          executeImport("overwrite");
        });
      }

      const resetAskBtn = document.getElementById("dojo-reset-ask");
      if (resetAskBtn) {
        resetAskBtn.addEventListener("click", function () {
          ui.confirmResetOpen = true;
          render();
        });
      }

      const resetCancelBtn = document.getElementById("dojo-reset-cancel");
      if (resetCancelBtn) {
        resetCancelBtn.addEventListener("click", function () {
          ui.confirmResetOpen = false;
          render();
        });
      }

      const resetConfirmBtn = document.getElementById("dojo-reset-confirm");
      if (resetConfirmBtn) {
        resetConfirmBtn.addEventListener("click", function () {
          repo.clear();
          const newToday = Logic.getTodayDateStr();
          state = {
            currentDate: newToday,
            questions: Logic.generateDailyTriplet({
              date: newToday,
              existingQuestions: [],
              records: [],
              bank: Bank,
            }),
            records: [],
          };
          ui.confirmResetOpen = false;
          ui.subTab = "quiz";
          ui.qType = "git";
          ui.speechOverride = "修行データを真っ新に初期化したでござる！心機一転スタートだ！";
          persist();
          render();
          showToast("道場データを初期化しました");
        });
      }
    }

    function render() {
      const dayQuestions = getQuestionsForDate(state.currentDate);
      let bodyHtml = "";
      if (ui.subTab === "quiz") {
        bodyHtml = renderQuizView(dayQuestions);
      } else if (ui.subTab === "history") {
        bodyHtml = renderHistoryView();
      } else {
        bodyHtml = renderSettingsView();
      }

      mount.innerHTML = renderHero(dayQuestions) + renderSubNav() + bodyHtml;
      bindEvents(dayQuestions);
    }

    render();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDojo);
  } else {
    initDojo();
  }
})();
