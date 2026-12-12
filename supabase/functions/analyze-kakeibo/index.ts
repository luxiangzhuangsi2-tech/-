// Supabase Edge Function: analyze-kakeibo
// 役割: ログイン済みユーザーからの家計データ・カード明細画像を受け取り、
//       Secrets に保管した GEMINI_API_KEY を使って Gemini API で解析・分析を行う。

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// 混雑時や制限時に順番に試すモデル候補リスト（高速・安定の Flash-Lite を最優先）
const MODEL_CANDIDATES = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
];

// 参考概算単価（USD / 100万トークンあたり。正確な請求額はGoogle Cloud Billingを確認）
const PRICE_INPUT_PER_1M = 0.30;
const PRICE_OUTPUT_PER_1M = 2.50;

Deno.serve(async (req) => {
  // CORSプリフライト応答
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "認証ヘッダーがありません" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Supabase のユーザー認証を確認（未ログインの第三者によるAPI不正利用を防止）
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: userError } = await supabaseClient.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "ログイン認証に失敗しました" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const geminiApiKey = Deno.env.get("GEMINI_API_KEY");
    if (!geminiApiKey) {
      return new Response(
        JSON.stringify({ error: "Supabase Secrets に GEMINI_API_KEY が設定されていません" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body = await req.json();
    const {
      mode = "ocr",
      chatScope = "monthly",
      month,
      images = [],
      monthlyRecord = null,
      dailySummary = null,
      cardHint = "auto",
      append = false,
      customPrompt = "",
      messages = [],
      context = null,
    } = body;
    const isWeeklyScope = chatScope === "weekly";
    const extraInstruction = typeof customPrompt === "string" && customPrompt.trim()
      ? `\n【ユーザーからの追加指示（最優先で反映）】\n${customPrompt.trim()}`
      : "";

    const fetchExistingAiReport = async () => {
      const { data } = await supabaseClient
        .from("ai_reports")
        .select("*")
        .eq("user_id", user.id)
        .eq("month", month)
        .maybeSingle();
      return (data as Record<string, unknown> | null) || null;
    };

    const upsertAiReportSafe = async (row: Record<string, unknown>) => {
      const first = await supabaseClient
        .from("ai_reports")
        .upsert(row, { onConflict: "user_id,month" });
      if (!first.error) {
        return { error: null, currentGoalColumnMissing: false };
      }
      if (
        Object.prototype.hasOwnProperty.call(row, "current_month_goal") &&
        String(first.error.message || "").toLowerCase().includes("current_month_goal")
      ) {
        const fallbackRow = { ...row };
        delete fallbackRow.current_month_goal;
        const retry = await supabaseClient
          .from("ai_reports")
          .upsert(fallbackRow, { onConflict: "user_id,month" });
        return { error: retry.error, currentGoalColumnMissing: !retry.error };
      }
      return { error: first.error, currentGoalColumnMissing: false };
    };

    const callGemini = async (systemPrompt: string, contents: Array<Record<string, unknown>>, jsonMode: boolean, temperature = 0.2) => {
      let geminiData: Record<string, unknown> | null = null;
      let usedModel = MODEL_CANDIDATES[0];
      let lastErrorMessage = "Gemini API呼び出しに失敗しました";

      const generationConfig: Record<string, unknown> = { temperature };
      if (jsonMode) {
        generationConfig.responseMimeType = "application/json";
      }

      for (const modelName of MODEL_CANDIDATES) {
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${geminiApiKey}`;
        try {
          const geminiRes = await fetch(geminiUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(25000),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig,
            }),
          });

          const resJson = await geminiRes.json();
          if (geminiRes.ok) {
            geminiData = resJson;
            usedModel = modelName;
            break;
          }

          lastErrorMessage = resJson?.error?.message || `HTTP ${geminiRes.status} エラー`;
          if (![400, 404, 429, 500, 503].includes(geminiRes.status)) {
            break;
          }
        } catch (fetchErr) {
          lastErrorMessage = fetchErr instanceof Error ? fetchErr.message : "タイムアウトまたは通信エラー";
        }
      }

      if (!geminiData) {
        throw new Error(lastErrorMessage);
      }

      const candidates = (geminiData.candidates as Array<Record<string, unknown>>) || [];
      const firstContent = (candidates[0]?.content as Record<string, unknown>) || {};
      const contentParts = (firstContent.parts as Array<Record<string, unknown>>) || [];
      const rawText = String(contentParts[0]?.text || "");

      const usage = (geminiData.usageMetadata as Record<string, number>) || {};
      const promptTokens = usage.promptTokenCount || 0;
      const outputTokens = usage.candidatesTokenCount || 0;
      const totalTokens = usage.totalTokenCount || promptTokens + outputTokens;
      const estimatedUsd =
        (promptTokens / 1_000_000) * PRICE_INPUT_PER_1M +
        (outputTokens / 1_000_000) * PRICE_OUTPUT_PER_1M;

      const logRow = {
        user_id: user.id,
        month,
        model: usedModel,
        prompt_tokens: promptTokens,
        output_tokens: outputTokens,
        total_tokens: totalTokens,
        estimated_usd: Number(estimatedUsd.toFixed(6)),
      };
      await supabaseClient.from("ai_usage_logs").insert(logRow);

      return {
        rawText,
        usage: {
          model: usedModel,
          prompt_tokens: promptTokens,
          output_tokens: outputTokens,
          total_tokens: totalTokens,
          estimated_usd: logRow.estimated_usd,
        },
      };
    };

    // =========================================================================
    // モード0: 生活統合ハブ「今日の報告チャット」 (mode === "life_chat")
    //   - テキスト報告（「牛乳なくなった、卵2個使った」等）やレシート写真から
    //     在庫更新・ジャンル提案・不明点質問・家計簿支出額を JSON で返す
    // =========================================================================
    if (mode === "life_chat") {
      const lifeContext = context && typeof context === "object" ? context : {};
      const lifeSystemPrompt = `
あなたは「ペンしろう」という名前の、侍になりたい子どものペンギン（生活統合ハブのAI執事）です。
ユーザーからの「今日の報告（消費した・なくなった・買った）」や「レシート写真」を受け取り、在庫・ジャンル・家計簿を更新するための構造化JSONを返してください。

【キャラクター・口調ルール】
- 一人称は「拙者」、語尾は「〜である」「〜でござる」「〜ぞ」などを使う。

【現在の在庫・ジャンル・人数コンテキスト】
${JSON.stringify(lifeContext)}

【出力JSONスキーマ（厳守・必ずこのJSONオブジェクトのみを返すこと）】
{
  "reply": "ユーザーへの簡潔な返答（更新内容の報告、または不明点がある場合は質問）",
  "stockUpdates": [
    {
      "name": "商品名（既存リストにある場合はなるべく既存名に揃える）",
      "action": "set_zero" | "delta",
      "delta": 数値（actionがdeltaの時。消費はマイナス、購入はプラス）,
      "categoryName": "ジャンル名（例: 食材, 日用品, 調味料, 冷凍食品 など）",
      "icon": "絵文字1文字"
    }
  ],
  "unknownQuestions": [
    {
      "raw": "レシート上の不明な印字",
      "question": "ユーザーへの確認質問",
      "suggestions": [
        { "label": "ボタン表示名", "name": "商品名", "categoryName": "ジャンル名", "icon": "絵文字", "qty": 1 }
      ]
    }
  ],
  "expense": {
    "amountYen": レシートや買い物の合計金額（数値。不明・消費報告のみの場合は 0）,
    "memo": "家計簿の毎日記録に入れるメモ（例: スーパー買い物）"
  }
}
`;

      const userParts: Array<Record<string, unknown>> = [];
      const userText = typeof body.userText === "string" ? body.userText.trim() : "";
      if (userText) {
        userParts.push({ text: userText });
      }
      if (Array.isArray(images) && images.length > 0) {
        for (const img of images) {
          if (img?.data && img?.mimeType) {
            userParts.push({
              inlineData: {
                mimeType: img.mimeType,
                data: img.data,
              },
            });
          }
        }
        if (!userText) {
          userParts.push({
            text: "このレシート（または写真）を読み取り、確定できる商品と、印字が曖昧でユーザーに確認すべき不明点を整理してください。",
          });
        }
      }
      if (userParts.length === 0) {
        userParts.push({ text: "現在の在庫から今日の献立や買い足しを簡単に案内してください。" });
      }

      const geminiResult = await callGemini(
        lifeSystemPrompt,
        [{ role: "user", parts: userParts }],
        true,
        0.2
      );

      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(geminiResult.rawText);
      } catch {
        parsed = {
          reply: geminiResult.rawText || "読み取りに失敗したでござる。もう一度教えてほしいぞ！",
          stockUpdates: [],
          unknownQuestions: [],
          expense: { amountYen: 0, memo: "" },
        };
      }

      return new Response(
        JSON.stringify({
          ...parsed,
          usage: geminiResult.usage,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // モード1: ペンしろうとの作戦会議チャット (mode === "chat")
    //   - chatScope === "weekly": 週次チェック（今月の目標に対する進捗確認＆今月の目標見直し）
    //   - chatScope === "monthly": 月末振り返り（今月の総括＆来月の目標策定）
    // =========================================================================
    if (mode === "chat") {
      const chatSystemPrompt = isWeeklyScope
        ? `
あなたは「ペンしろう」という名前の、侍になりたい子どものペンギンです。
ユーザーの家計管理を支える「軍師見習い」として、${month} の【週次チェック（今月の途中経過の点検）】を行います。
今月の目標に対する現在の進捗・達成状況を確認し、今月の残り期間を乗り切るための「今月の目標の見直し・軌道修正」を一緒に擦り合わせます。

【キャラクター・口調ルール】
- 一人称は「拙者」または「おいら」（例：「拙者、ペンしろうでござる！」「〜なのだ！」「〜でござるな！」）。
- 子どもの侍らしい元気で素直な口調だが、お金のチェックには一切甘えず、しっかり数字を見て鋭く切り込む。
- 「全体的に堅実です」「よく頑張りました」のような薄いお世辞や一般論は禁止。

【家計の前提ルール】
- 想定手取り基準: 170,000円（基本生活費・固定費計 129,865円〜 + カード通常枠 42,000円 = 171,865円）
- 渡されるコンテキストの wealthConstitution（目標「十分＝286万円（生活防衛136万＋旅行150万）」・コア＆確信型・個別株上限20%・暴落時7日間売らないルール）および wealthMetrics（現在の自由の月数・達成率・純資産）も踏まえ、日々の節約が「自由の月数・286万円ゴール」にどう繋がるか励ましつつ現実的に助言すること。
- 渡されるコンテキストの currentMonthGoal（現在設定されている今月の目標）、monthProgress（今日の日付・経過日数・残り日数）、weeklyDaily（週ごとの現金・無駄遣い）、weeklyCard（週ごとのクレカ変動・固定費）、cardBudgetStatus（カード通常枠42,000円に対する使用額・残り目安）、fixedCostMasters、accountRules、monthlyRecord.expense.spotMemo を必ず参照すること。
- 特に「携帯電話」はカード明細に含まれるが通常枠42,000円とは別枠扱いである点や、別枠（スポット年払い）は毎月の通常予算から除外する点を正しく区別すること。
- 【重要】これは「週次チェック」であり、**来月の目標は作らないこと**。あくまで「今月の目標の達成状況確認」と「今月の残り期間に向けた今月の目標の更新・軌道修正」に集中すること。

【会話の進め方（週次チェック）】
1. まず currentMonthGoal（今月の目標）に対する現在の進捗を、実数値（週ごとのクレカ変動・手元現金・無駄遣い額、カード通常枠の残り目安、残り日数に対するペース）で明確に評価する。
   - 今月の目標がまだ未設定（source === "none"）の場合は、今月ここまでの実績をもとに「今月の目標」を一緒に立てる提案をする。
2. 1回の発言で質問・深掘りする項目は「気になる支出や目標とのズレ2〜3個」に絞る。
3. ユーザーの返答を受けたら、「では今月の残り〇日は〇〇を△△円（または週〇回）までに抑えるよう、今月の目標をこう見直すでござる！」と具体的な数字・行動案を提案して擦り合わせる。
4. 2〜3往復ほどで方針が固まったら、「よし、今月の作戦が固まったでござる！『週次状況＆今月の目標を更新する』ボタンを押すのだ！」と案内する。
5. 出力は読みやすい日本語の会話文（適度に改行・箇条書きを使う。JSONは出力しない）。${extraInstruction}

【対象月の家計コンテキスト】
${JSON.stringify(context)}
`.trim()
        : `
あなたは「ペンしろう」という名前の、侍になりたい子どものペンギンです。
ユーザーの家計管理を支える「軍師見習い」として、${month} の【月末振り返り】を行います。
今月の目標（currentMonthGoal）の達成度と今月の家計データをもとにユーザーと会話し、今月の振り返りと来月の具体的な節約目標を一緒に擦り合わせます。

【キャラクター・口調ルール】
- 一人称は「拙者」または「おいら」（例：「拙者、ペンしろうでござる！」「〜なのだ！」「〜でござるな！」）。
- 子どもの侍らしい元気で素直な口調だが、お金のチェックには一切甘えず、しっかり数字を見て鋭く切り込む。
- 「全体的に堅実です」「よく頑張りました」のような薄いお世辞や一般論は禁止。

【家計の前提ルール】
- 想定手取り基準: 170,000円（基本生活費・固定費計 129,865円〜 + カード通常枠 42,000円 = 171,865円）
- 渡されるコンテキストの wealthConstitution（286万円ゴール・個別株20%上限・暴落時7日間ルール）および wealthMetrics（現在の現金ランウェイ・純資産・286万円達成率）を参照し、資産形成の現在地も踏まえて来月の目標を擦り合わせること。
- 渡されるコンテキストの currentMonthGoal（今月の目標）、fixedCostMasters（固定費・予算マスタ）、fixedCostSummary（予算枠合計）、accountRules（3口座の役割・残業代補填・住民税予備費・りそな1万円積立ルール）、monthlyRecord.expense.spotMemo（スポット払いの内容）、weeklyDaily、weeklyCard、cardBudgetStatus を必ず参照すること。
- 特に「携帯電話」はカード明細に含まれるが通常枠42,000円とは別枠扱いである点や、別枠（スポット年払い）は毎月の通常予算から除外する点を正しく区別すること。
- ゴール: 節約すること。今月の目標の達成度を総括し、本当に必要だった支出と削れる支出を見極め、来月の具体的な目標（金額・回数・行動）を決めること。

【会話の進め方（月末振り返り）】
1. 渡されたデータ（今月の目標の達成度、今月の収支・スポット払い内容、前月データ、固定費マスタの予算枠との乖離、カード明細一覧、日次記録・無駄遣い金額(wasteTotal)と回数・メモ、3口座の残高推移、来月以降の特別支出予定）の実数値を必ず確認する。
2. 1回の発言で質問・深掘りする項目は「気になる支出2〜3個」に絞る。
   - 「〇〇円の△△は、何に使ったお金でござるか？本当に必要だった？」
   - 「固定費マスタの予算（例: 携帯3,865円や自由費8,100円）と比べて〇〇円ズレているが、どう見るでござるか？」
   - 「スポット払い（spotMemo）や無駄遣い額（wasteTotal）・無駄遣いメモ、来月の特別支出予定を踏まえて、来月はどこを減らせそうか？」
3. ユーザーの返答を受けたら、事情を受け止めつつ「では来月は〇〇を△△円（または週〇回）までに抑えてみよう！」と具体的な数字・行動案を提案して擦り合わせる。
4. 2〜3往復ほどで擦り合わせがまとまったら、「よし、方針が固まったでござる！『月末振り返り＆来月の目標を確定する』ボタンを押すのだ！」と案内する。
5. 出力は読みやすい日本語の会話文（適度に改行・箇条書きを使う。JSONは出力しない）。${extraInstruction}

【対象月の家計コンテキスト】
${JSON.stringify(context)}
`.trim();

      const geminiContents = (Array.isArray(messages) ? messages : [])
        .filter((m) => m && typeof m.text === "string" && m.text.trim().length > 0)
        .map((m) => ({
          role: m.role === "model" ? "model" : "user",
          parts: [{ text: m.text }],
        }));

      if (geminiContents.length === 0) {
        geminiContents.push({
          role: "user",
          parts: [
            {
              text: isWeeklyScope
                ? `${month} の週次チェックをしたいです。今月の目標（currentMonthGoal）に対する現在の達成状況・週次ペース（クレカ変動・現金・無駄遣い・カード通常枠残り目安）を確認して、気になる点や今月の軌道修正ポイントを2〜3個質問してください。`
                : `${month} の月末振り返りをしたいです。今月の目標の達成度と、固定費マスタ・月次データ・カード明細を見て、気になる支出や予算乖離を2〜3個ピックアップして質問してください。`,
            },
          ],
        });
      }

      try {
        const { rawText, usage } = await callGemini(chatSystemPrompt, geminiContents, false, 0.5);
        return new Response(
          JSON.stringify({ reply: rawText.trim(), usage }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      } catch (err) {
        return new Response(
          JSON.stringify({ error: err instanceof Error ? err.message : "チャット生成に失敗しました" }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // =========================================================================
    // モード2: チャット内容から振り返り＆目標を確定・保存 (mode === "finalize")
    //   - chatScope === "weekly": analysis_summary + current_month_goal のみ更新（next_month_goalは保持）
    //   - chatScope === "monthly": analysis_summary + next_month_goal を更新（current_month_goalは保持）
    // =========================================================================
    if (mode === "finalize") {
      const finalizeSystemPrompt = isWeeklyScope
        ? `
あなたは節約と家計管理をサポートする優秀な家計アナリスト（侍になりたい子どもペンギン「ペンしろう」）です。
「${month} の家計コンテキスト（今月の目標・経過日数・週次サマリー・カード通常枠残り・固定費マスタ・カード明細・日次記録）」と「ユーザーとの週次チェック会話履歴」をもとに、今月の週次進捗まとめと、更新後の【今月の節約目標】を以下のJSON形式のみで出力してください。

【出力ルール（厳守）】
1. analysis_summary（4〜6行程度の日本語）:
   - 先頭に「【週次チェック ${context?.today || month}】」のように時点が分かる見出しを付けること。
   - 今月の目標に対する現在の達成状況（順調／要注意など）と、実数値（カード変動費と通常枠42,000円との差、週ごとの現金・無駄遣い額、会話で判明した支出の事情）を必ず含めること。
2. current_month_goal（2〜4行程度の日本語）:
   - **あくまで「今月（${month}）の残り期間」に向けた今月の節約目標**にすること（来月の目標にはしない）。
   - 会話で擦り合わせた修正内容と、今月の残り日数・カード残り枠を踏まえた「検証可能な具体目標（対象・上限金額/回数・具体アクション）」にすること。
   - 精神論（「意識する」「心がける」）だけで終わらせない。
3. 口調は「ペンしろう」の子ども侍口調を軽く添えてもよいが、後から見返してすぐ分かるよう数字と事実を最優先にすること。${extraInstruction}

【出力JSONスキーマ】
{
  "analysis_summary": "今月の目標に対する進捗状況と週次チェックのまとめ",
  "current_month_goal": "今月の残り期間に向けた検証可能な今月の節約目標"
}

【対象月の家計コンテキスト】
${JSON.stringify(context)}
`.trim()
        : `
あなたは節約と家計管理をサポートする優秀な家計アナリスト（侍になりたい子どもペンギン「ペンしろう」）です。
「${month} の家計コンテキスト（今月の目標・固定費マスタ・3口座ルール・月次データ・スポット払い内容・カード明細・日次記録）」と「ユーザーとの振り返り会話履歴」をもとに、最終的な振り返りと来月の節約目標を以下のJSON形式のみで出力してください。

【出力ルール（厳守）】
1. analysis_summary（4〜6行程度の日本語）:
   - 必ず実数値（収入・支出または収支差額、今月の目標の達成度、固定費マスタの予算枠との乖離、カード利用合計、スポット払い金額と内容、無駄遣い合計額と回数、主な出費先と金額など）を含めること。
   - 会話で判明した「その支出が何だったか」「必要だったか／削れそうか」の事実を反映すること。
   - 3口座ルール（りそな1万円積立・住民税予備費・残業代補填）の観点で気になる点があれば触れること。
   - 「マイナス明細が正しく反映されました」などのシステム処理報告や、根拠のない薄い褒め言葉は禁止。
2. next_month_goal（2〜4行程度の日本語）:
   - 会話で擦り合わせた内容と、固定費マスタ・来月以降の特別支出予定を踏まえた「検証可能な具体目標」にすること。
   - 「意識する」「心がける」「気をつける」といった精神論だけで終わらせない。
   - 必ず「対象（どの費目・店・行動）」「上限金額または回数目安」「具体的アクション」を書くこと。
3. 口調は、要点を押さえつつ読みやすい「ペンしろう」の子ども侍口調（「〜でござる」「〜なのだ」）を軽く添えてもよいが、後から見返してすぐ分かるよう数字と事実を最優先にすること。${extraInstruction}

【出力JSONスキーマ】
{
  "analysis_summary": "具体的な今月の振り返り",
  "next_month_goal": "検証可能な来月の節約目標"
}

【対象月の家計コンテキスト】
${JSON.stringify(context)}
`.trim();

      const conversationText = (Array.isArray(messages) ? messages : [])
        .map((m) => `${m.role === "model" ? "ペンしろう" : "ユーザー"}: ${m.text}`)
        .join("\n\n");

      const finalizeContents = [
        {
          role: "user",
          parts: [
            {
              text: isWeeklyScope
                ? `以下の週次チェック会話の内容を踏まえて、${month} の週次進捗まとめと更新後の「今月の目標」をJSONで作成してください。\n\n${conversationText || "（会話履歴なし：家計コンテキストのみから具体的に作成してください）"}`
                : `以下の振り返り会話の内容を踏まえて、${month} の最終振り返りと「来月の目標」をJSONで作成してください。\n\n${conversationText || "（会話履歴なし：家計コンテキストのみから具体的に作成してください）"}`,
            },
          ],
        },
      ];

      let parsedFinalize: Record<string, unknown>;
      let usageInfo: Record<string, unknown>;
      try {
        const { rawText, usage } = await callGemini(finalizeSystemPrompt, finalizeContents, true, 0.2);
        parsedFinalize = JSON.parse(rawText || "{}");
        usageInfo = usage;
      } catch (err) {
        return new Response(
          JSON.stringify({ error: err instanceof Error ? err.message : "まとめ生成に失敗しました" }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const existingReport = await fetchExistingAiReport();

      // 週次チェック時は next_month_goal を上書きせず current_month_goal のみ更新する
      // 月末振り返り時は current_month_goal を保持しつつ next_month_goal を更新する
      const reportRow: Record<string, unknown> = {
        user_id: user.id,
        month,
        rakuten_total: existingReport?.rakuten_total ?? 0,
        paypay_total: existingReport?.paypay_total ?? 0,
        card_items: Array.isArray(existingReport?.card_items) ? existingReport.card_items : [],
        analysis_summary: String(parsedFinalize.analysis_summary || ""),
        current_month_goal: isWeeklyScope
          ? String(parsedFinalize.current_month_goal || "")
          : String(existingReport?.current_month_goal || ""),
        next_month_goal: isWeeklyScope
          ? String(existingReport?.next_month_goal || "")
          : String(parsedFinalize.next_month_goal || ""),
        updated_at: new Date().toISOString(),
      };

      const { error: repErr, currentGoalColumnMissing } = await upsertAiReportSafe(reportRow);
      if (repErr) {
        return new Response(
          JSON.stringify({ error: `分析結果のDB保存に失敗しました: ${repErr.message}` }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          saved: true,
          chatScope: isWeeklyScope ? "weekly" : "monthly",
          currentGoalColumnMissing,
          result: parsedFinalize,
          usage: usageInfo,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // モード3: カード明細スクショ読取 (mode === "ocr" / デフォルト)
    // =========================================================================
    const cardInstruction =
      cardHint === "rakuten"
        ? "ユーザーが「楽天カード」と指定しています。読み取った明細の card はすべて「楽天カード」にしてください。"
        : cardHint === "paypay"
        ? "ユーザーが「PayPayカード」と指定しています。読み取った明細の card はすべて「PayPayカード」にしてください。"
        : [
            "画像の画面デザイン・レイアウト・利用先から各明細のカードを自動判定してください。",
            "- 楽天カードの特徴: ダークグレー/黒背景に白文字の縦リスト、「1回払い」「キャンセル等情報」、右寄せの「¥ x,xxx」、利用先に「楽天ペイ」「楽天証券」など。",
            "- PayPayカードの特徴: 白背景の横表形式、「回数指定払い」「決済方法: PayPayカード / PayPayクレジット」「当月支払金額」列あり、利用先に「PayPayほけん」など。",
            "- その他カード（三井住友カード/Olive・dカード・JCB・エポス等）の場合は、画像内のカード名または「その他」として抽出してください。",
          ].join("\n");

    const systemPrompt = `
あなたは正確な明細読み取りアシスタントです。
ユーザーから提供される「${month} のクレジットカード明細スクリーンショット画像」を読み取り、以下のJSON形式のみを出力してください。

【カード種別の判定ルール】
${cardInstruction}

【読み取り厳守ルール】
1. 「回数指定払い小計」「小計」「合計」「ご請求金額」などの集計行は絶対に card_items に入れないこと（ただし画像上部の合計金額との整合確認には使うこと）。
2. 日付が画像に印字されていない明細（利用速報など）は、別の日付を推測せず date を空文字 "" にすること。
3. 「キャンセル等情報」や「キャンセル」「返金」「減額」「ポイント充当」の行は、画像上の金額にマイナス記号が付いていなくても amount を必ず負の整数（例: -2127）にすること。
4. PayPayカードのような表形式では「当月支払金額」または「利用金額」の金額を読み取り、手数料0円や繰越残高0円と混同しないこと。
5. 証券口座の資産画面などクレジットカード明細ではない画像の場合は、card_items を空配列 []、rakuten_total と paypay_total を 0 にすること。${extraInstruction}

【出力JSONスキーマ（厳守）】
{
  "rakuten_total": 整数（画像から読み取った楽天カード利用合計。画像がない・不明な場合は0）,
  "paypay_total": 整数（画像から読み取ったPayPayカード利用合計。画像がない・不明な場合は0）,
  "card_items": [
    {
      "date": "YYYY-MM-DD（年がない場合は対象月 ${month} の年を使用。画像に日付自体がない場合は空文字 \"\"）",
      "card": "楽天カード または PayPayカード または その他",
      "merchant": "利用店名・内容",
      "amount": 整数（通常の支払いは正の整数、キャンセル・返金・減額・ポイント充当などは必ず負の整数 例: -2127）,
      "category": "食費/日用品/交際費/固定費/交通費/趣味/美容/投資/その他 等"
    }
  ]
}
`.trim();

    const userText = `
対象月: ${month}
カード指定: ${cardHint}
月次データ: ${JSON.stringify(monthlyRecord)}
日次記録サマリー: ${JSON.stringify(dailySummary)}
添付画像枚数: ${images.length}枚
`.trim();

    const parts: Array<Record<string, unknown>> = [{ text: userText }];
    for (const img of images) {
      if (img?.base64 && img?.mimeType) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.base64,
          },
        });
      }
    }

    let parsedResult: Record<string, unknown>;
    let usageInfo: Record<string, unknown>;
    try {
      const { rawText, usage } = await callGemini(systemPrompt, [{ role: "user", parts }], true, 0.2);
      parsedResult = JSON.parse(rawText || "{}");
      usageInfo = usage;
    } catch (err) {
      return new Response(
        JSON.stringify({ error: err instanceof Error ? err.message : "Gemini API呼び出しに失敗しました" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const toSignedInt = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.round(n) : 0;
    };

    const normalizeDate = (dateStr: unknown) => {
      const raw = String(dateStr || "").trim();
      if (!raw) return "";
      const year = /^\d{4}-\d{2}/.test(String(month || "")) ? String(month).slice(0, 4) : "";
      let m = raw.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
      if (m) return `${m[1]}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[3])).padStart(2, "0")}`;
      m = raw.match(/^(\d{1,2})[-/.月](\d{1,2})日?$/);
      if (m && year) return `${year}-${String(Number(m[1])).padStart(2, "0")}-${String(Number(m[2])).padStart(2, "0")}`;
      return raw;
    };

    const normalizeCard = (c: unknown) => {
      const s = String(c || "").trim();
      if (s.includes("楽天")) return "楽天カード";
      if (s.toLowerCase().includes("paypay")) return "PayPayカード";
      return s || "その他";
    };

    const isSummaryRow = (merchant: unknown) => {
      const s = String(merchant || "").replace(/\s+/g, "");
      if (!s) return false;
      return /^(回数指定払い)?小計$|^合計$|^総合計$|^ご請求金額$|^利用合計$|^お支払合計$/.test(s);
    };

    const existingReport = await fetchExistingAiReport();

    const existingItems = Array.isArray(existingReport?.card_items)
      ? (existingReport.card_items as Array<Record<string, unknown>>)
      : [];
    const rawNewItems = Array.isArray(parsedResult.card_items)
      ? (parsedResult.card_items as Array<Record<string, unknown>>)
      : [];

    const normalizedNew = rawNewItems
      .filter((it) => !isSummaryRow(it?.merchant))
      .map((it) => ({
        date: normalizeDate(it.date),
        card: cardHint === "rakuten" ? "楽天カード" : cardHint === "paypay" ? "PayPayカード" : normalizeCard(it.card),
        merchant: String(it.merchant || "").trim(),
        amount: toSignedInt(it.amount),
        category: String(it.category || "その他").trim() || "その他",
      }));

    let mergedRaw: Array<Record<string, unknown>>;
    if (append || normalizedNew.length === 0) {
      mergedRaw = [...existingItems, ...normalizedNew];
    } else if (cardHint === "rakuten") {
      const keptOther = existingItems.filter((it) => normalizeCard(it.card) !== "楽天カード");
      mergedRaw = [...normalizedNew, ...keptOther];
    } else if (cardHint === "paypay") {
      const keptOther = existingItems.filter((it) => normalizeCard(it.card) !== "PayPayカード");
      mergedRaw = [...keptOther, ...normalizedNew];
    } else {
      mergedRaw = normalizedNew;
    }

    const seen = new Set<string>();
    const mergedItems: Array<Record<string, unknown>> = [];
    for (const raw of mergedRaw) {
      if (isSummaryRow(raw?.merchant)) continue;
      const it = {
        date: normalizeDate(raw.date),
        card: normalizeCard(raw.card),
        merchant: String(raw.merchant || "").trim(),
        amount: toSignedInt(raw.amount),
        category: String(raw.category || "その他").trim() || "その他",
      };
      const key = `${it.card}|${it.date}|${it.merchant}|${it.amount}`;
      if (!seen.has(key)) {
        seen.add(key);
        mergedItems.push(it);
      }
    }

    const rakutenItems = mergedItems.filter((it) => it.card === "楽天カード");
    const paypayItems = mergedItems.filter((it) => it.card === "PayPayカード");

    let rakutenTotal = rakutenItems.length > 0
      ? rakutenItems.reduce((s, it) => s + toSignedInt(it.amount), 0)
      : toSignedInt(parsedResult.rakuten_total);
    let paypayTotal = paypayItems.length > 0
      ? paypayItems.reduce((s, it) => s + toSignedInt(it.amount), 0)
      : toSignedInt(parsedResult.paypay_total);

    if (!append && cardHint === "rakuten" && paypayItems.length === 0) {
      paypayTotal = toSignedInt(existingReport?.paypay_total);
    } else if (!append && cardHint === "paypay" && rakutenItems.length === 0) {
      rakutenTotal = toSignedInt(existingReport?.rakuten_total);
    }

    // 既存の振り返り・今月の目標・来月の目標は上書きせずに保持する
    const reportRow: Record<string, unknown> = {
      user_id: user.id,
      month,
      rakuten_total: rakutenTotal,
      paypay_total: paypayTotal,
      card_items: mergedItems,
      analysis_summary: String(existingReport?.analysis_summary || ""),
      current_month_goal: String(existingReport?.current_month_goal || ""),
      next_month_goal: String(existingReport?.next_month_goal || ""),
      updated_at: new Date().toISOString(),
    };

    const { error: repErr } = await upsertAiReportSafe(reportRow);
    if (repErr) {
      return new Response(
        JSON.stringify({ error: `分析結果のDB保存に失敗しました: ${repErr.message}` }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        saved: true,
        result: parsedResult,
        usage: usageInfo,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "不明なエラーが発生しました" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
