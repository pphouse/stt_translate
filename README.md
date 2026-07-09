# STT 同時翻訳オーバーレイ

PC の音声を **Azure Speech** で日本語認識し、**Cerebras API** でリアルタイム英訳。
字幕を **Document Picture-in-Picture** で最前面に浮かせ、タブや他アプリに切り替えても
表示され続けるオーバーレイ字幕を実現する Web アプリ（Next.js / Vercel）。

## 機能

- 🎧 **音声ソース切替**: システム/タブ音声（画面共有経由）または マイク
- 🗣️ **日本語認識**: Azure Speech の連続認識（partial 結果でリアルタイム表示）
- 🌐 **英訳**: Cerebras（OpenAI 互換・超高速推論）で低遅延翻訳
- 🪟 **最前面オーバーレイ**: Document PiP の常に最前面ウィンドウに字幕を表示。
  他タブ・他アプリ（動画/会議/ゲーム等）の上でも見え続ける
- 🔒 API キーはすべてサーバー（Vercel Functions）側に保持。ブラウザには
  Azure の短命トークンのみ渡す

## アーキテクチャ

```
ブラウザ                                  Vercel Functions            外部API
──────────────────────────────────       ──────────────────          ─────────
getUserMedia / getDisplayMedia
   │ MediaStream
   ▼
AudioContext(16kHz) + AudioWorklet
   │ 16bit PCM
   ▼
Azure Speech SDK (ja-JP) ◀── token ──── /api/speech-token ────────▶ Azure Speech
   │ 認識テキスト(ja)
   ▼
/api/translate ─────────────────────────────────────────────────▶ Cerebras
   │ 翻訳(en)
   ▼
字幕UI  +  Document PiP オーバーレイ(最前面)
```

## セットアップ

### 1. 依存インストール

```bash
npm install
```

### 2. 環境変数

`.env.example` を `.env.local` にコピーして値を設定：

| 変数 | 説明 |
|------|------|
| `AZURE_SPEECH_KEY` | Azure Speech のキー（**方式A/推奨**: サーバー側に隠す） |
| `AZURE_SPEECH_REGION` | リージョン（例: `japaneast` / `eastus`） |
| `NEXT_PUBLIC_AZURE_SPEECH_KEY` | 方式B（簡単）: ブラウザから直接接続。設定時はこちらを優先 |
| `NEXT_PUBLIC_AZURE_SPEECH_REGION` | 同上のリージョン |
| `CEREBRAS_API_KEY` | Cerebras の API キー（**必ずサーバー専用。`NEXT_PUBLIC_` を付けない**） |
| `CEREBRAS_MODEL` | 任意。既定 `llama-3.3-70b` |

**Azure 認証の2方式:**
- **方式A（推奨・安全）**: `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` を設定。
  キーはサーバーに留まり、ブラウザには `/api/speech-token` 発行の短命トークンのみ渡る。
- **方式B（簡単）**: `NEXT_PUBLIC_AZURE_SPEECH_KEY` / `NEXT_PUBLIC_AZURE_SPEECH_REGION`
  を設定するとブラウザから直接接続。ただし **キーが公開バンドルに露出**するため、
  Azure ポータルでそのキーに使用量上限を設定しておくこと。

> ⚠️ **Cerebras キーには絶対に `NEXT_PUBLIC_` を付けないでください。** 付けるとブラウザに
> 露出し、第三者に使われます。翻訳は `/api/translate`（サーバー）経由で呼ぶ設計です。

- Azure Speech: <https://portal.azure.com> で「Speech」リソースを作成
- Cerebras: <https://cloud.cerebras.ai/> で API キーを発行

### 3. ローカル起動

```bash
npm run dev
# http://localhost:3000
```

## 使い方

1. **音声ソース**を選択（システム/タブ音声 or マイク）
2. **▶ 開始** を押す
   - システム音声の場合、共有ダイアログで対象タブ/画面を選び
     **「タブの音声も共有」を必ず有効化**
   - マイクの場合はマイク許可を承認
3. 日本語が認識され、英訳字幕がリアルタイム表示される
4. **🪟 オーバーレイ表示** で最前面の字幕小窓を開く。
   他のタブ・アプリに切り替えても字幕が浮いたまま追従する

## Vercel へのデプロイ

1. このリポジトリを Vercel にインポート
2. Project Settings → Environment Variables に上記4変数を登録
3. Deploy（フレームワークは Next.js が自動検出）

> HTTPS 必須（マイク/画面共有 API のため）。Vercel は自動で HTTPS。

## 動作要件・制約

- **オーバーレイ（Document Picture-in-Picture）は Chrome / Edge のデスクトップ版のみ**
  （Firefox・Safari は非対応）。ページ内字幕表示は他ブラウザでも動作
- **システム音声のキャプチャ**はブラウザ/OS に依存
  - タブ音声共有: Chrome/Edge で対応
  - システム全体の音声: Windows + Chrome/Edge が最も確実
    （macOS はブラウザからのシステム音声取得に制限あり。マイク or 仮想オーディオ推奨）
- Azure の認証トークンは約10分で失効するため、アプリが8分ごとに自動更新

## 主なファイル

| パス | 役割 |
|------|------|
| `app/page.js` | UI・字幕表示・Document PiP オーバーレイ制御 |
| `app/lib/recognizer.js` | 音声取得→PCM変換→Azure連続認識のセッション |
| `public/pcm-worklet.js` | AudioWorklet（Float32→16bit PCM 変換） |
| `app/api/speech-token/route.js` | Azure 短命トークン発行 |
| `app/api/translate/route.js` | Cerebras 翻訳プロキシ |
