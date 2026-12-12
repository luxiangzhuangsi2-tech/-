const test = require("node:test");
const assert = require("node:assert/strict");

const DojoLogic = require("../dojo-logic.js");
const DojoBank = require("../dojo-bank.js");

test("内蔵問題バンクにGit全10ステップ・IT用語4ジャンル・英単語が揃っている", () => {
  assert.ok(DojoBank.git.length >= 20, "Git問題は20問以上あること");
  assert.ok(DojoBank.it.length >= 20, "IT用語問題は20問以上あること");
  assert.ok(DojoBank.en.length >= 20, "英単語問題は20問以上あること");

  const gitTopics = new Set(DojoBank.git.map((q) => q.topic));
  DojoLogic.GIT_CURRICULUM_STEPS.forEach((step) => {
    assert.ok(gitTopics.has(step.key), `Gitステップ ${step.key} が存在すること`);
  });

  const itTopics = new Set(DojoBank.it.map((q) => q.topic));
  DojoLogic.IT_GENRES.forEach((g) => {
    assert.ok(itTopics.has(g.key), `ITジャンル ${g.key} が存在すること`);
  });

  // 全問題が4択・【事実】解説を持つこと
  [...DojoBank.git, ...DojoBank.it, ...DojoBank.en].forEach((q) => {
    assert.equal(q.choices.length, 4, `${q.bankKey} は4択であること`);
    assert.ok(q.explanation.includes("【事実】"), `${q.bankKey} は【事実】解説を持つこと`);
  });
});

test("shuffleQuestionChoices は正解インデックスを偏りなく分散させる", () => {
  const sample = {
    id: "test-1",
    choices: ["正解", "誤りA", "誤りB", "誤りC"],
    answer: 0,
  };
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < 400; i++) {
    const shuffled = DojoLogic.shuffleQuestionChoices(sample);
    assert.equal(shuffled.choices[shuffled.answer], "正解");
    counts[shuffled.answer] += 1;
  }
  counts.forEach((c, idx) => {
    assert.ok(c > 50, `選択肢 ${idx} の出現回数(${c})が極端に偏っていないこと`);
  });
});

test("generateDailyTriplet は1日3問を生成し、IT用語ジャンルをローテーション＆弱点を優先復習する", () => {
  const day1 = DojoLogic.generateDailyTriplet({
    date: "2026-12-13",
    existingQuestions: [],
    records: [],
    bank: DojoBank,
  });
  assert.equal(day1.length, 3);
  assert.deepEqual(
    day1.map((q) => q.type),
    ["git", "it", "en"]
  );
  assert.equal(day1[0].topic, "basics");
  assert.equal(day1[1].topic, "forensics");

  const day2 = DojoLogic.generateDailyTriplet({
    date: "2026-12-14",
    existingQuestions: day1,
    records: [
      {
        id: day1[2].id,
        date: "2026-12-13",
        type: "en",
        topic: "vocabulary",
        topicLabel: "エンジニア英単語",
        title: day1[2].title,
        selectedIdx: 1,
        correct: false,
        confidence: 1,
        note: "復習対象",
        updatedAt: "2026-12-13T10:00:00Z",
      },
    ],
    bank: DojoBank,
  });
  assert.equal(day2[0].topic, "commit");
  assert.equal(day2[1].topic, "security");
  assert.notEqual(day2[1].title, day1[1].title);
});

test("computeStats は通算正答率と連続学習日数（ストリーク）を正しく計算する", () => {
  const records = [
    { id: "2026-12-11-git", date: "2026-12-11", correct: true, confidence: 3 },
    { id: "2026-12-12-git", date: "2026-12-12", correct: false, confidence: 1 },
    { id: "2026-12-13-git", date: "2026-12-13", correct: true, confidence: 2 },
    { id: "2026-12-13-it", date: "2026-12-13", correct: true, confidence: 3 },
  ];
  const stats = DojoLogic.computeStats(records, "2026-12-13");
  assert.equal(stats.totalAnswered, 4);
  assert.equal(stats.correctCount, 3);
  assert.equal(stats.accuracyRate, 75);
  assert.equal(stats.streakDays, 3);
});

test("エクスポート（PENSHIROU_V3:）とインポート（合体・上書き）が正しく動作する", () => {
  const stateA = {
    currentDate: "2026-12-13",
    questions: [
      {
        id: "2026-12-13-git",
        date: "2026-12-13",
        type: "git",
        title: "A",
        choices: ["1", "2", "3", "4"],
        answer: 0,
      },
    ],
    records: [
      {
        id: "2026-12-13-git",
        date: "2026-12-13",
        correct: false,
        confidence: 1,
        note: "古いメモ",
        updatedAt: "2026-12-13T09:00:00Z",
      },
    ],
  };
  const stateB = {
    currentDate: "2026-12-14",
    questions: [
      {
        id: "2026-12-13-git",
        date: "2026-12-13",
        type: "git",
        title: "A",
        choices: ["1", "2", "3", "4"],
        answer: 0,
      },
      {
        id: "2026-12-14-git",
        date: "2026-12-14",
        type: "git",
        title: "B",
        choices: ["1", "2", "3", "4"],
        answer: 1,
      },
    ],
    records: [
      {
        id: "2026-12-13-git",
        date: "2026-12-13",
        correct: true,
        confidence: 3,
        note: "更新メモ",
        updatedAt: "2026-12-14T09:00:00Z",
      },
    ],
  };

  const exported = DojoLogic.exportDojoPayload(stateB);
  assert.ok(exported.startsWith("PENSHIROU_V3:"));
  const parsed = DojoLogic.parseDojoPayload(exported);

  const merged = DojoLogic.mergeDojoState(stateA, parsed, "merge");
  assert.equal(merged.questions.length, 2);
  assert.equal(merged.records.length, 1);
  assert.equal(merged.records[0].note, "更新メモ");
  assert.equal(merged.currentDate, "2026-12-14");

  const overwritten = DojoLogic.mergeDojoState(stateA, parsed, "overwrite");
  assert.equal(overwritten.questions.length, 2);
  assert.equal(overwritten.currentDate, "2026-12-14");

  assert.throws(() => DojoLogic.parseDojoPayload("INVALID_PREFIX:abc"));
  // 不正スキーマ（choices欠落など）を拒否すること
  const brokenPayload =
    "PENSHIROU_V3:" + Buffer.from(JSON.stringify({ questions: [{}], records: [] }), "utf8").toString("base64");
  assert.throws(() => DojoLogic.parseDojoPayload(brokenPayload));
});
