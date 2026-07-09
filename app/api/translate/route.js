// Cerebras の OpenAI 互換 API を使って翻訳する。API キーはサーバー側に留める。
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LANG_NAMES = {
  en: "English",
  ja: "Japanese",
  ko: "Korean",
  "zh-Hans": "Simplified Chinese",
  es: "Spanish",
  fr: "French",
  de: "German",
};

export async function POST(req) {
  const apiKey = process.env.CEREBRAS_API_KEY;
  const model = process.env.CEREBRAS_MODEL || "llama-3.3-70b";

  if (!apiKey) {
    return Response.json(
      { error: "CEREBRAS_API_KEY が未設定です" },
      { status: 500 }
    );
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "不正なリクエストです" }, { status: 400 });
  }

  const text = (body?.text || "").trim();
  const target = LANG_NAMES[body?.target] || "English";
  const source = LANG_NAMES[body?.source] || "Japanese";

  if (!text) {
    return Response.json({ translation: "" });
  }

  try {
    const res = await fetch("https://api.cerebras.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 512,
        messages: [
          {
            role: "system",
            content:
              `You are a real-time subtitle translation engine. ` +
              `Translate the ${source} text into natural, concise ${target}. ` +
              `Output ONLY the translation with no quotes, no notes, no explanations. ` +
              `If the input is empty or untranslatable, output an empty string.`,
          },
          { role: "user", content: text },
        ],
      }),
    });

    if (!res.ok) {
      const detail = await res.text();
      return Response.json(
        { error: `Cerebras 呼び出しに失敗しました (${res.status})`, detail },
        { status: 502 }
      );
    }

    const data = await res.json();
    const translation = data?.choices?.[0]?.message?.content?.trim() || "";
    return Response.json({ translation });
  } catch (err) {
    return Response.json(
      { error: "Cerebras への接続に失敗しました", detail: String(err) },
      { status: 502 }
    );
  }
}
