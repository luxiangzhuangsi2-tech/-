// Supabase Edge Function: analyze-kakeibo
// 役割: ログイン済みユーザーからの家計データ・カード明細画像を受け取り、
//       Secrets に保管した GEMINI_API_KEY を使って Gemini API で解析・分析を行う。

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MODEL_NAME = "gemini-3.8-flash";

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
    const { month, images = [], monthlyRecord = null, dailySummary = null } = body;

    const systemPrompt = `
あなたは節約と家計管理をサポートする優秀な家計アナリストです。
ユーザーから提供される「${month} の家計データ（月次・日次）」と「クレジットカード明細のスクリーンショット画像（任意）」を読み取り、以下のJSON形式のみを出力してください。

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
      "amount": 整数,
      "category": "食費/日用品/交際費/固定費/趣味/その他 等"
    }
  ],
  "analysis_summary": "今月の収支・現金利用・無駄遣い回数・カード明細を踏まえた具体的な振り返り（3〜5行程度の日本語）",
  "next_month_goal": "来月の節約に向けた具体的で実行しやすい目標（金額目安や行動目標を2〜3行の日本語で）"
}
`.trim();

    const userText = `
対象月: ${month}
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

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${geminiApiKey}`;
    const geminiRes = await fetch(geminiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      }),
    });

    const geminiData = await geminiRes.json();
    if (!geminiRes.ok) {
      return new Response(
        JSON.stringify({ error: geminiData?.error?.message || "Gemini API呼び出しに失敗しました" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsedResult = JSON.parse(rawText);

    const usage = geminiData?.usageMetadata || {};
    const promptTokens = usage.promptTokenCount || 0;
    const outputTokens = usage.candidatesTokenCount || 0;
    const totalTokens = usage.totalTokenCount || promptTokens + outputTokens;
    const estimatedUsd =
      (promptTokens / 1_000_000) * PRICE_INPUT_PER_1M +
      (outputTokens / 1_000_000) * PRICE_OUTPUT_PER_1M;

    return new Response(
      JSON.stringify({
        result: parsedResult,
        usage: {
          model: MODEL_NAME,
          prompt_tokens: promptTokens,
          output_tokens: outputTokens,
          total_tokens: totalTokens,
          estimated_usd: Number(estimatedUsd.toFixed(6)),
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
