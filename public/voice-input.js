// Send 20 ms frames of mono PCM to the silence detector.
class VoiceInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Int16Array(320);
    this.cursor = this.phase = this.sum = this.count = 0;
  }
  process(inputs) {
    const mono = inputs[0]?.[0];
    if (!mono) return true;
    for (const sample of mono) {
      this.sum += sample;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      this.frame[this.cursor++] = Math.round(
        32767 * Math.max(-1, Math.min(1, this.sum / this.count)),
      );
      this.sum = this.count = 0;
      if (this.cursor === this.frame.length) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Int16Array(320);
        this.cursor = 0;
      }
    }
    return true;
  }
}
registerProcessor("voice-input", VoiceInput);
