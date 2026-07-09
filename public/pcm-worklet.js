// AudioWorklet: 入力音声(AudioContext の sampleRate=16000 にリサンプル済み)を
// 16bit PCM (Int16) に変換し、約100msごとにメインスレッドへ送る。
// Azure Speech SDK の PushAudioInputStream (16kHz/16bit/mono) にそのまま流し込む。
class PCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._targetSamples = 1600; // 16000Hz * 0.1s = 100ms
  }

  process(inputs, outputs) {
    const input = inputs[0];
    if (input && input[0]) {
      const channel = input[0];
      for (let i = 0; i < channel.length; i++) {
        this._buffer.push(channel[i]);
      }

      // グラフを生かすため入力をそのまま出力へ通す(後段の gain=0 で無音化)
      const output = outputs[0];
      if (output && output[0]) {
        output[0].set(channel);
      }

      if (this._buffer.length >= this._targetSamples) {
        const pcm = new Int16Array(this._buffer.length);
        for (let i = 0; i < this._buffer.length; i++) {
          let s = Math.max(-1, Math.min(1, this._buffer[i]));
          pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        this.port.postMessage(pcm.buffer, [pcm.buffer]);
        this._buffer = [];
      }
    }
    return true;
  }
}

registerProcessor("pcm-processor", PCMProcessor);
