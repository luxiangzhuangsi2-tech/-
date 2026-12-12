/**
 * ペンしろうの毎日IT・Git修行道場 - 純粋ロジック＆リポジトリ層
 * ブラウザ（window.DojoLogic）と Node.js（module.exports）の両方で動作する。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.DojoLogic = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORAGE_KEY = "penshirou_dojo_state_v3";
  const EXPORT_PREFIX = "PENSHIROU_V3:";

  const GIT_CURRICULUM_STEPS = [
    { key: "basics", label: "1. Gitの基本", desc: "Gitとは・git init" },
    { key: "commit", label: "2. 記録する", desc: "git add / git commit" },
    { key: "inspect", label: "3. 確認する", desc: "status / log / diff" },
    { key: "branch", label: "4. 枝分かれ", desc: "switch -c / branch" },
    { key: "merge", label: "5. 合流する", desc: "merge / コンフリクト" },
    { key: "remote", label: "6. 遠隔連携", desc: "clone / push / pull" },
    { key: "github", label: "7. GitHub基本", desc: ".gitignore / README" },
    { key: "pr", label: "8. レビュー", desc: "Pull Request" },
    { key: "undo", label: "9. 取り消す", desc: "restore / revert / reset" },
    { key: "team", label: "10. チーム開発", desc: "stash / tag / Issue" },
  ];

  const IT_GENRES = [
    { key: "forensics", label: "デジタルフォレンジックス" },
    { key: "security", label: "セキュリティ" },
    { key: "network", label: "ネットワーク・Web" },
    { key: "infra", label: "OS・インフラ・DB・AI" },
  ];

  /**
   * 4択の選択肢を偏りなくシャッフルし、新しい正解インデックスを返す純粋関数
   */
  function shuffleQuestionChoices(question, rng) {
    const randomFn = typeof rng === "function" ? rng : Math.random;
    const choices = Array.isArray(question.choices) ? question.choices.slice(0, 4) : [];
    if (choices.length !== 4) {
      throw new Error("choices must contain exactly 4 items");
    }
    const indexed = choices.map(function (text, idx) {
      return { text: text, isCorrect: idx === question.answer };
    });
    for (let i = indexed.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1));
      const tmp = indexed[i];
      indexed[i] = indexed[j];
      indexed[j] = tmp;
    }
    const newAnswer = indexed.findIndex(function (item) {
      return item.isCorrect;
    });
    return Object.assign({}, question, {
      choices: indexed.map(function (item) {
        return item.text;
      }),
      answer: newAnswer,
    });
  }

  /**
   * 日付文字列 (YYYY-MM-DD) を加算する
   */
  function addDaysToDateStr(dateStr, days) {
    const parts = String(dateStr || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) {
      return getTodayDateStr();
    }
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
    return d.toISOString().slice(0, 10);
  }

  function getTodayDateStr(now) {
    const d = now instanceof Date ? now : new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  /**
   * 連続学習日数（ストリーク）と通算正答率を計算する
   */
  function computeStats(records, referenceDateStr) {
    const list = Array.isArray(records) ? records : [];
    const totalAnswered = list.length;
    const correctCount = list.filter(function (r) {
      return Boolean(r && r.correct);
    }).length;
    const accuracyRate =
      totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 1000) / 10 : 0;

    // 学習日一覧をユニーク・降順で取得
    const dateSet = new Set();
    list.forEach(function (r) {
      if (r && typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
        dateSet.add(r.date);
      }
    });
    const sortedDates = Array.from(dateSet).sort().reverse();
    let streakDays = 0;
    if (sortedDates.length > 0) {
      const today = referenceDateStr || getTodayDateStr();
      const yesterday = addDaysToDateStr(today, -1);
      // 今日または昨日に学習していれば連続カウント開始（あるいは最新日から連続カウント）
      let cursor = sortedDates[0] === today || sortedDates[0] === yesterday ? sortedDates[0] : null;
      if (cursor) {
        while (dateSet.has(cursor)) {
          streakDays += 1;
          cursor = addDaysToDateStr(cursor, -1);
        }
      }
    }

    return {
      totalAnswered: totalAnswered,
      correctCount: correctCount,
      accuracyRate: accuracyRate,
      streakDays: streakDays,
    };
  }

  /**
   * Gitカリキュラム10ステップごとの進捗を計算する
   */
  function computeGitProgress(records) {
    const list = (Array.isArray(records) ? records : []).filter(function (r) {
      return r && r.type === "git";
    });
    return GIT_CURRICULUM_STEPS.map(function (step) {
      const matched = list.filter(function (r) {
        return r.topic === step.key;
      });
      const answered = matched.length;
      const mastered = matched.filter(function (r) {
        return r.correct && r.confidence >= 2;
      }).length;
      const pct = answered === 0 ? 0 : Math.min(100, Math.round((mastered / answered) * 100));
      return {
        key: step.key,
        label: step.label,
        desc: step.desc,
        answered: answered,
        mastered: mastered,
        pct: pct,
      };
    });
  }

  /**
   * 弱点（不正解または自信度1：あやしい）の記録を抽出
   */
  function getWeaknessRecords(records) {
    const list = Array.isArray(records) ? records : [];
    return list
      .filter(function (r) {
        return r && (!r.correct || r.confidence === 1);
      })
      .slice()
      .sort(function (a, b) {
        return String(b.updatedAt || b.date).localeCompare(String(a.updatedAt || a.date));
      });
  }

  /**
   * 指定日・履歴・内蔵バンクから1日3問（Git / IT用語 / 英単語）を生成する
   * 不正解・自信度1の復習優先＆重複防止＆正解インデックス均等シャッフルを実施
   */
  function generateDailyTriplet(params) {
    const date = (params && params.date) || getTodayDateStr();
    const existingQuestions = (params && params.existingQuestions) || [];
    const records = (params && params.records) || [];
    const bank = (params && params.bank) || { git: [], it: [], en: [] };
    const rng = (params && params.rng) || Math.random;

    const recordMap = new Map();
    records.forEach(function (r) {
      if (r && r.id) recordMap.set(r.id, r);
    });

    const weakTopicsByType = { git: new Set(), it: new Set(), en: new Set() };
    const weakBankKeys = new Set();
    records.forEach(function (r) {
      if (!r) return;
      if (!r.correct || r.confidence === 1) {
        if (weakTopicsByType[r.type]) weakTopicsByType[r.type].add(r.topic);
        const q = existingQuestions.find(function (item) {
          return item.id === r.id;
        });
        if (q && q.bankKey) weakBankKeys.add(q.bankKey);
      }
    });

    const usedBankKeys = new Set();
    const usedTitles = new Set();
    existingQuestions.forEach(function (q) {
      if (q && q.bankKey) usedBankKeys.add(q.bankKey);
      if (q && q.title) usedTitles.add(q.title);
    });

    // 1. Git問題の選定（10ステップ順 → 1周後は弱点優先 → 未出題）
    function pickGitQuestion() {
      const pool = Array.isArray(bank.git) ? bank.git : [];
      if (pool.length === 0) return null;

      // まだ1度も出題されていないステップを順番に探す
      const coveredSteps = new Set(
        existingQuestions
          .filter(function (q) {
            return q.type === "git";
          })
          .map(function (q) {
            return q.topic;
          })
      );
      for (let i = 0; i < GIT_CURRICULUM_STEPS.length; i++) {
        const stepKey = GIT_CURRICULUM_STEPS[i].key;
        if (!coveredSteps.has(stepKey)) {
          const cand = pool.find(function (item) {
            return item.topic === stepKey && !usedBankKeys.has(item.bankKey);
          });
          if (cand) return cand;
        }
      }

      // 1周済みなら、弱点トピックの別バリエーション（未出題優先）を探す
      if (weakTopicsByType.git.size > 0) {
        const weakCand =
          pool.find(function (item) {
            return weakTopicsByType.git.has(item.topic) && !usedBankKeys.has(item.bankKey);
          }) ||
          pool.find(function (item) {
            return weakTopicsByType.git.has(item.topic) && !weakBankKeys.has(item.bankKey);
          }) ||
          pool.find(function (item) {
            return weakTopicsByType.git.has(item.topic);
          });
        if (weakCand) return Object.assign({}, weakCand, { isReview: true });
      }

      // 未出題の応用・別問
      const unused = pool.find(function (item) {
        return !usedBankKeys.has(item.bankKey) && !usedTitles.has(item.title);
      });
      if (unused) return unused;

      // すべて1巡した場合はランダム選択
      return pool[Math.floor(rng() * pool.length)];
    }

    // 2. IT用語問題の選定（4ジャンルローテーション＆既出用語除外）
    function pickItQuestion() {
      const pool = Array.isArray(bank.it) ? bank.it : [];
      if (pool.length === 0) return null;

      const itCount = existingQuestions.filter(function (q) {
        return q.type === "it";
      }).length;
      const targetGenre = IT_GENRES[itCount % IT_GENRES.length].key;

      // ターゲットジャンルの未出題
      let cand = pool.find(function (item) {
        return item.topic === targetGenre && !usedBankKeys.has(item.bankKey) && !usedTitles.has(item.title);
      });
      if (cand) return cand;

      // なければ他ジャンルの未出題
      cand = pool.find(function (item) {
        return !usedBankKeys.has(item.bankKey) && !usedTitles.has(item.title);
      });
      if (cand) return cand;

      // すべて出題済みなら弱点ジャンル優先
      if (weakTopicsByType.it.size > 0) {
        const weakCand = pool.find(function (item) {
          return weakTopicsByType.it.has(item.topic);
        });
        if (weakCand) return Object.assign({}, weakCand, { isReview: true });
      }
      return pool[Math.floor(rng() * pool.length)];
    }

    // 3. 英単語問題の選定（弱点復習優先 → 未出題）
    function pickEnQuestion() {
      const pool = Array.isArray(bank.en) ? bank.en : [];
      if (pool.length === 0) return null;

      // 未出題を優先しつつ、弱点復習があれば混ぜる
      const unused = pool.find(function (item) {
        return !usedBankKeys.has(item.bankKey) && !usedTitles.has(item.title);
      });
      if (unused && weakBankKeys.size === 0) return unused;

      // 弱点問題が過去にあって、まだ今日復習していなければ優先再出題
      if (weakBankKeys.size > 0) {
        const weakCand = pool.find(function (item) {
          return weakBankKeys.has(item.bankKey);
        });
        // ただし同じものが連続しすぎないよう、未出題がある場合は2回に1回程度にするか未出題優先
        if (weakCand && (!unused || rng() < 0.5)) {
          return Object.assign({}, weakCand, { isReview: true });
        }
      }

      if (unused) return unused;
      return pool[Math.floor(rng() * pool.length)];
    }

    const picked = [
      { type: "git", raw: pickGitQuestion() },
      { type: "it", raw: pickItQuestion() },
      { type: "en", raw: pickEnQuestion() },
    ];

    const result = [];
    picked.forEach(function (entry) {
      if (!entry.raw) return;
      const base = Object.assign({}, entry.raw, {
        id: date + "-" + entry.type,
        date: date,
        type: entry.type,
      });
      result.push(shuffleQuestionChoices(base, rng));
    });

    return result;
  }

  /**
   * UTF-8 安全な Base64 エンコード/デコード
   */
  function encodeBase64Utf8(str) {
    if (typeof Buffer !== "undefined") {
      return Buffer.from(str, "utf8").toString("base64");
    }
    return btoa(unescape(encodeURIComponent(str)));
  }

  function decodeBase64Utf8(b64) {
    if (typeof Buffer !== "undefined") {
      return Buffer.from(b64, "base64").toString("utf8");
    }
    return decodeURIComponent(escape(atob(b64)));
  }

  /**
   * データを PENSHIROU_V3:<Base64> 形式へエクスポート
   */
  function exportDojoPayload(state) {
    const payload = {
      version: 3,
      exportedAt: new Date().toISOString(),
      currentDate: state.currentDate || getTodayDateStr(),
      questions: Array.isArray(state.questions) ? state.questions : [],
      records: Array.isArray(state.records) ? state.records : [],
    };
    const json = JSON.stringify(payload);
    return EXPORT_PREFIX + encodeBase64Utf8(json);
  }

  /**
   * PENSHIROU_V3:<Base64> 文字列を検証・デコード
   */
  function parseDojoPayload(rawText) {
    const trimmed = String(rawText || "").trim();
    if (!trimmed.startsWith(EXPORT_PREFIX)) {
      throw new Error("引き継ぎ文字列は「PENSHIROU_V3:」で始まる必要があります。");
    }
    const b64 = trimmed.slice(EXPORT_PREFIX.length).trim();
    if (!b64) {
      throw new Error("引き継ぎデータの中身が空です。");
    }
    let parsed;
    try {
      const json = decodeBase64Utf8(b64);
      parsed = JSON.parse(json);
    } catch (e) {
      throw new Error("引き継ぎデータの解析に失敗しました（破損している可能性があります）。");
    }
    if (!parsed || !Array.isArray(parsed.questions) || !Array.isArray(parsed.records)) {
      throw new Error("引き継ぎデータの形式が正しくありません。");
    }
    const validQuestions = parsed.questions.every(function (q) {
      return (
        q &&
        typeof q.id === "string" &&
        typeof q.date === "string" &&
        (q.type === "git" || q.type === "it" || q.type === "en") &&
        typeof q.title === "string" &&
        Array.isArray(q.choices) &&
        q.choices.length === 4 &&
        Number.isInteger(q.answer) &&
        q.answer >= 0 &&
        q.answer <= 3
      );
    });
    if (!validQuestions) {
      throw new Error("問題データの構造が不正なため読み込めませんでした。");
    }
    const validRecords = parsed.records.every(function (r) {
      return r && typeof r.id === "string" && typeof r.date === "string";
    });
    if (!validRecords) {
      throw new Error("学習履歴データの構造が不正なため読み込めませんでした。");
    }
    return {
      currentDate: parsed.currentDate || getTodayDateStr(),
      questions: parsed.questions,
      records: parsed.records,
    };
  }

  /**
   * インポートデータを現在状態と「合体（merge）」または「上書き（overwrite）」する
   */
  function mergeDojoState(currentState, importedState, mode) {
    if (mode === "overwrite") {
      return {
        currentDate: importedState.currentDate || getTodayDateStr(),
        questions: importedState.questions.slice(),
        records: importedState.records.slice(),
      };
    }

    // merge モード: id 重複を排除しつつ新しい updatedAt を優先
    const questionMap = new Map();
    (currentState.questions || []).forEach(function (q) {
      if (q && q.id) questionMap.set(q.id, q);
    });
    (importedState.questions || []).forEach(function (q) {
      if (q && q.id && !questionMap.has(q.id)) {
        questionMap.set(q.id, q);
      }
    });

    const recordMap = new Map();
    (currentState.records || []).forEach(function (r) {
      if (r && r.id) recordMap.set(r.id, r);
    });
    (importedState.records || []).forEach(function (r) {
      if (!r || !r.id) return;
      const existing = recordMap.get(r.id);
      if (!existing) {
        recordMap.set(r.id, r);
      } else {
        const curTime = String(existing.updatedAt || existing.date || "");
        const newTime = String(r.updatedAt || r.date || "");
        if (newTime >= curTime) {
          recordMap.set(r.id, r);
        }
      }
    });

    const mergedQuestions = Array.from(questionMap.values()).sort(function (a, b) {
      return String(a.id).localeCompare(String(b.id));
    });
    const mergedRecords = Array.from(recordMap.values()).sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });

    return {
      currentDate:
        String(importedState.currentDate || "") > String(currentState.currentDate || "")
          ? importedState.currentDate
          : currentState.currentDate || getTodayDateStr(),
      questions: mergedQuestions,
      records: mergedRecords,
    };
  }

  /**
   * 永続化リポジトリ（localStorage 実装。将来のクラウドDB差し替えを見据えた抽象化）
   */
  function createDojoRepository(storage) {
    const store =
      storage ||
      (typeof window !== "undefined" && window.localStorage ? window.localStorage : null);

    return {
      load: function () {
        if (!store) return null;
        try {
          const raw = store.getItem(STORAGE_KEY);
          if (!raw) return null;
          return JSON.parse(raw);
        } catch (e) {
          return null;
        }
      },
      save: function (state) {
        if (!store) return false;
        try {
          store.setItem(STORAGE_KEY, JSON.stringify(state));
          return true;
        } catch (e) {
          return false;
        }
      },
      clear: function () {
        if (!store) return;
        try {
          store.removeItem(STORAGE_KEY);
        } catch (e) {
          // ignore
        }
      },
    };
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    EXPORT_PREFIX: EXPORT_PREFIX,
    GIT_CURRICULUM_STEPS: GIT_CURRICULUM_STEPS,
    IT_GENRES: IT_GENRES,
    shuffleQuestionChoices: shuffleQuestionChoices,
    addDaysToDateStr: addDaysToDateStr,
    getTodayDateStr: getTodayDateStr,
    computeStats: computeStats,
    computeGitProgress: computeGitProgress,
    getWeaknessRecords: getWeaknessRecords,
    generateDailyTriplet: generateDailyTriplet,
    exportDojoPayload: exportDojoPayload,
    parseDojoPayload: parseDojoPayload,
    mergeDojoState: mergeDojoState,
    createDojoRepository: createDojoRepository,
  };
});
