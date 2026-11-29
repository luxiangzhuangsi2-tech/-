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
    const { month, images = [], monthlyRecord = null, dailySummary = null, cardHint = "auto", append = false } = body;

    const cardInstruction =
      cardHint === "rakuten"
        ? "ユーザーが「楽天カード」と指定しています。読み取った明細の card はすべて「楽天カード」にしてください。"
        : cardHint === "paypay"
        ? "ユーザーが「PayPayカード」と指定しています。読み取った明細の card はすべて「PayPayカード」にしてください。"
        : "画像の画面デザイン・色・ロゴ・アプリ名・利用先（例: 楽天ペイや楽天関連があれば「楽天カード」、PayPay保険やPayPay関連があれば「PayPayカード」）から各明細のカードを自動判定してください。";

    const systemPrompt = `
あなたは節約と家計管理をサポートする優秀な家計アナリストです。
ユーザーから提供される「${month} の家計データ（月次・日次）」と「クレジットカード明細のスクリーンショット画像（任意）」を読み取り、以下のJSON形式のみを出力してください。

【カード種別の判定ルール】
- ${cardInstruction}

【家計の前提ルール】
- 想定手取り基準: 170,000円（基本生活費・固定費計 129,865円 + カード通常枠 42,000円 = 171,865円）
- ゴール: 節約すること。今月を振り返り、来月の具体的な目標を決めること。

【出力JSONスキーマ（厳守）】
{
  "rakuten_total": 整数（画像から読み取った楽天カード利用合計。画像がない・不明な場合は0）,
  "paypay_total": 整数（画像から読み取ったPayPayカード利用合計。画像がない・不明な場合は0）,
  "card_items": [
    {
      "date": "YYYY-MM-DD または MM/DD",
      "card": "楽天カード または PayPayカード または その他",
      "merchant": "利用店名・内容",
      "amount": 整数（通常の支払いは正の整数、キャンセル・返金・減額・ポイント充当などのマイナス明細は必ず負の整数 例: -1500）,
      "category": "食費/日用品/交際費/固定費/趣味/その他 等"
    }
  ],
  "analysis_summary": "今月の収支・現金利用・無駄遣い回数・カード明細を踏まえた具体的な振り返り（3〜5行程度の日本語）",
  "next_month_goal": "来月の節約に向けた具体的で実行しやすい目標（金額目安や行動目標を2〜3行の日本語で）"
}
`.trim();

    const userText = `
対象月: ${month}
カード指定: ${cardHint}
月次データ: ${JSON.stringify(monthlyRecord)}
日次記録サマリー: ${JSON.stringify(dailySummary)}
添付画像枚数: ${images.length}枚
`.trim();

    // Gemini API リクエストの parts を構築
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

    let geminiData: Record<string, unknown> | null = null;
    let usedModel = MODEL_CANDIDATES[0];
    let lastErrorMessage = "Gemini API呼び出しに失敗しました";

    for (const modelName of MODEL_CANDIDATES) {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${geminiApiKey}`;
      try {
        const geminiRes = await fetch(geminiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(25000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.2,
            },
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
      return new Response(
        JSON.stringify({ error: lastErrorMessage }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const candidates = (geminiData.candidates as Array<Record<string, unknown>>) || [];
    const firstContent = (candidates[0]?.content as Record<string, unknown>) || {};
    const contentParts = (firstContent.parts as Array<Record<string, unknown>>) || [];
    const rawText = String(contentParts[0]?.text || "{}");
    const parsedResult = JSON.parse(rawText);

    const usage = (geminiData.usageMetadata as Record<string, number>) || {};
    const promptTokens = usage.promptTokenCount || 0;
    const outputTokens = usage.candidatesTokenCount || 0;
    const totalTokens = usage.totalTokenCount || promptTokens + outputTokens;
    const estimatedUsd =
      (promptTokens / 1_000_000) * PRICE_INPUT_PER_1M +
      (outputTokens / 1_000_000) * PRICE_OUTPUT_PER_1M;

    const toInt = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
    };

    // 既存レポートがあれば取得し、片方のカード指定時はもう片方のカード明細を残す
    const { data: existingReport } = await supabaseClient
      .from("ai_reports")
      .select("rakuten_total, paypay_total, card_items")
      .eq("user_id", user.id)
      .eq("month", month)
      .maybeSingle();

    const existingItems = Array.isArray(existingReport?.card_items)
      ? (existingReport.card_items as Array<Record<string, unknown>>)
      : [];
    const newItems = Array.isArray(parsedResult.card_items)
      ? (parsedResult.card_items as Array<Record<string, unknown>>)
      : [];

    let mergedItems = newItems;
    let rakutenTotal = toInt(parsedResult.rakuten_total);
    let paypayTotal = toInt(parsedResult.paypay_total);

    if (append) {
      const normalizedNew = newItems.map((it) => ({
        ...it,
        card: cardHint === "rakuten" ? "楽天カード" : cardHint === "paypay" ? "PayPayカード" : it.card,
      }));
      mergedItems = [...existingItems, ...normalizedNew];
      rakutenTotal = toInt(existingReport?.rakuten_total) + toInt(parsedResult.rakuten_total);
      paypayTotal = toInt(existingReport?.paypay_total) + toInt(parsedResult.paypay_total);
    } else if (cardHint === "rakuten") {
      const normalizedNew = newItems.map((it) => ({ ...it, card: "楽天カード" }));
      const keptOther = existingItems.filter((it) => it.card !== "楽天カード");
      mergedItems = [...normalizedNew, ...keptOther];
      if (rakutenTotal === 0) {
        rakutenTotal = normalizedNew.reduce((s, it) => s + toInt(it.amount), 0);
      }
      paypayTotal = toInt(existingReport?.paypay_total);
    } else if (cardHint === "paypay") {
      const normalizedNew = newItems.map((it) => ({ ...it, card: "PayPayカード" }));
      const keptOther = existingItems.filter((it) => it.card !== "PayPayカード");
      mergedItems = [...keptOther, ...normalizedNew];
      if (paypayTotal === 0) {
        paypayTotal = normalizedNew.reduce((s, it) => s + toInt(it.amount), 0);
      }
      rakutenTotal = toInt(existingReport?.rakuten_total);
    }

    // ブラウザを閉じても結果が残るよう、Edge Function 側から直接 DB へ保存する
    const reportRow = {
      user_id: user.id,
      month,
      rakuten_total: rakutenTotal,
      paypay_total: paypayTotal,
      card_items: mergedItems,
      analysis_summary: String(parsedResult.analysis_summary || ""),
      next_month_goal: String(parsedResult.next_month_goal || ""),
      updated_at: new Date().toISOString(),
    };

    const { error: repErr } = await supabaseClient
      .from("ai_reports")
      .upsert(reportRow, { onConflict: "user_id,month" });
    if (repErr) {
      return new Response(
        JSON.stringify({ error: `分析結果のDB保存に失敗しました: ${repErr.message}` }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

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

    return new Response(
      JSON.stringify({
        saved: true,
        result: parsedResult,
        usage: {
          model: usedModel,
          prompt_tokens: promptTokens,
          output_tokens: outputTokens,
          total_tokens: totalTokens,
          estimated_usd: logRow.estimated_usd,
        },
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
