// Azure Speech の短命トークンを発行する。サブスクリプションキーはサーバー側に留め、
// ブラウザにはトークン(約10分有効)とリージョンのみを渡す。
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const key =
    process.env.AZURE_SPEECH_KEY || process.env.NEXT_PUBLIC_AZURE_SPEECH_KEY;
  const region =
    process.env.AZURE_SPEECH_REGION ||
    process.env.NEXT_PUBLIC_AZURE_SPEECH_REGION;

  if (!key || !region) {
    return Response.json(
      { error: "AZURE_SPEECH_KEY / AZURE_SPEECH_REGION が未設定です" },
      { status: 500 }
    );
  }

  try {
    const res = await fetch(
      `https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": key,
          "Content-Length": "0",
        },
      }
    );

    if (!res.ok) {
      const detail = await res.text();
      return Response.json(
        { error: `Azure トークン発行に失敗しました (${res.status})`, detail },
        { status: 502 }
      );
    }

    const token = await res.text();
    return Response.json(
      { token, region },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return Response.json(
      { error: "Azure への接続に失敗しました", detail: String(err) },
      { status: 502 }
    );
  }
}
