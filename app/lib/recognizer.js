"use client";

import * as SpeechSDK from "microsoft-cognitiveservices-speech-sdk";

// マイク or システム音声(タブ/画面共有)を取得し、16kHz PCM に変換して
// Azure Speech の連続認識にストリーミングするセッション。
export class TranslatorSession {
  constructor({ mode = "mic", onInterim, onFinal, onError, onStatus } = {}) {
    this.mode = mode;
    this.onInterim = onInterim || (() => {});
    this.onFinal = onFinal || (() => {});
    this.onError = onError || (() => {});
    this.onStatus = onStatus || (() => {});

    this._recognizer = null;
    this._audioCtx = null;
    this._workletNode = null;
    this._sourceNode = null;
    this._gainNode = null;
    this._mediaStream = null;
    this._pushStream = null;
    this._refreshTimer = null;
    this._stopped = false;
  }

  async _fetchToken() {
    const res = await fetch("/api/speech-token", { cache: "no-store" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `トークン取得に失敗 (${res.status})`);
    }
    return res.json();
  }

  async _getMediaStream() {
    if (this.mode === "system") {
      // タブ/システム音声を取得するには画面共有(video)が必要。
      // ユーザーは共有ダイアログで「タブの音声も共有」にチェックする必要がある。
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error(
          "共有した音声トラックがありません。共有ダイアログで「タブ/システムの音声を共有」を有効にしてください。"
        );
      }
      // 映像は不要なので停止(音声トラックは維持)
      stream.getVideoTracks().forEach((t) => t.stop());
      return stream;
    }

    // マイク
    return navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  }

  async start() {
    this._stopped = false;
    this.onStatus("connecting");

    // 認証方式の決定:
    //  - NEXT_PUBLIC_AZURE_SPEECH_KEY があればブラウザから直接接続 (fromSubscription)
    //  - なければ /api/speech-token の短命トークンを使う (キーをサーバー側に隠す)
    const publicKey = process.env.NEXT_PUBLIC_AZURE_SPEECH_KEY;
    const publicRegion = process.env.NEXT_PUBLIC_AZURE_SPEECH_REGION;
    this._usingToken = !(publicKey && publicRegion);

    let tokenInfo = null;
    if (this._usingToken) {
      tokenInfo = await this._fetchToken();
    }

    this._mediaStream = await this._getMediaStream();

    // 音声トラックが終了(共有停止など)したら自動で停止
    this._mediaStream.getAudioTracks().forEach((track) => {
      track.addEventListener("ended", () => {
        if (!this._stopped) this.stop("音声ソースが終了しました");
      });
    });

    // 16kHz にリサンプルする AudioContext
    this._audioCtx = new (window.AudioContext || window.webkitAudioContext)({
      sampleRate: 16000,
    });
    await this._audioCtx.audioWorklet.addModule("/pcm-worklet.js");

    // Azure 側へ流し込む PushStream (16kHz/16bit/mono)
    const format = SpeechSDK.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1);
    this._pushStream = SpeechSDK.AudioInputStream.createPushStream(format);

    this._sourceNode = this._audioCtx.createMediaStreamSource(this._mediaStream);
    this._workletNode = new AudioWorkletNode(this._audioCtx, "pcm-processor");
    this._workletNode.port.onmessage = (ev) => {
      if (!this._stopped && this._pushStream) {
        this._pushStream.write(ev.data);
      }
    };

    // グラフを生かすため出力へ繋ぐが gain=0 で無音化(エコー防止)
    this._gainNode = this._audioCtx.createGain();
    this._gainNode.gain.value = 0;
    this._sourceNode.connect(this._workletNode);
    this._workletNode.connect(this._gainNode);
    this._gainNode.connect(this._audioCtx.destination);

    // 認識器
    const speechConfig = this._usingToken
      ? SpeechSDK.SpeechConfig.fromAuthorizationToken(
          tokenInfo.token,
          tokenInfo.region
        )
      : SpeechSDK.SpeechConfig.fromSubscription(publicKey, publicRegion);
    speechConfig.speechRecognitionLanguage = "ja-JP";
    const audioConfig = SpeechSDK.AudioConfig.fromStreamInput(this._pushStream);
    this._recognizer = new SpeechSDK.SpeechRecognizer(speechConfig, audioConfig);

    this._recognizer.recognizing = (_s, e) => {
      if (e.result?.text) this.onInterim(e.result.text);
    };
    this._recognizer.recognized = (_s, e) => {
      if (
        e.result?.reason === SpeechSDK.ResultReason.RecognizedSpeech &&
        e.result.text
      ) {
        this.onFinal(e.result.text);
      }
    };
    this._recognizer.canceled = (_s, e) => {
      if (e.reason === SpeechSDK.CancellationReason.Error) {
        this.onError(new Error(e.errorDetails || "認識がキャンセルされました"));
      }
    };

    await new Promise((resolve, reject) => {
      this._recognizer.startContinuousRecognitionAsync(resolve, reject);
    });

    // トークン方式のときのみ、約10分で失効するため8分ごとに更新
    if (this._usingToken) {
      this._refreshTimer = setInterval(async () => {
        try {
          const fresh = await this._fetchToken();
          if (this._recognizer)
            this._recognizer.authorizationToken = fresh.token;
        } catch (err) {
          this.onError(err);
        }
      }, 8 * 60 * 1000);
    }

    this.onStatus("running");
  }

  async stop(reason) {
    if (this._stopped) return;
    this._stopped = true;

    if (this._refreshTimer) clearInterval(this._refreshTimer);
    this._refreshTimer = null;

    try {
      if (this._recognizer) {
        await new Promise((resolve) => {
          this._recognizer.stopContinuousRecognitionAsync(resolve, resolve);
        });
        this._recognizer.close();
      }
    } catch {
      /* noop */
    }
    this._recognizer = null;

    try {
      this._pushStream?.close();
    } catch {
      /* noop */
    }
    this._pushStream = null;

    try {
      this._workletNode?.disconnect();
      this._gainNode?.disconnect();
      this._sourceNode?.disconnect();
      if (this._audioCtx && this._audioCtx.state !== "closed") {
        await this._audioCtx.close();
      }
    } catch {
      /* noop */
    }
    this._audioCtx = null;

    this._mediaStream?.getTracks().forEach((t) => t.stop());
    this._mediaStream = null;

    this.onStatus("idle", reason);
  }
}
