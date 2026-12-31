// Mono 16 kHz input arrives in 20 ms frames. Adapt to low-level room noise
// without learning normal sustained speech as silence.
export class Activity {
  private floor = 65;
  private voiced = 0;
  private pauses = 0;
  private quiet = 0;
  detect(frame: Int16Array) {
    let energy = 0;
    for (const sample of frame) energy += sample * sample;
    const rms = Math.sqrt(energy / Math.max(1, frame.length));
    const active = rms > Math.max(135, Math.min(560, this.floor * 2.65));
    if (!active || rms < 260)
      this.floor += (rms - this.floor) * (rms < this.floor ? .08 : .015);
    if (active) {
      if (this.quiet >= 9 && this.voiced) this.pauses++;
      this.quiet = 0;
      this.voiced++;
    } else this.quiet++;
    return active;
  }
  get pauseFrames() {
    return this.pauses ? 46 : this.voiced >= 65 ? 36 : 30;
  }
  end() {
    this.voiced = this.pauses = this.quiet = 0;
  }
}

// Store only audio that has not been sent. Drain at most three times real
// time to avoid overflowing the WebSocket when a handshake takes seconds.
export class PendingAudio {
  private frames: Int16Array[] = [];
  get size() { return this.frames.length; }
  add(frame: Int16Array) {
    if (this.size >= 1500) return false;
    this.frames.push(frame);
    return true;
  }
  prepend(frames: Int16Array[]) {
    if (this.size + frames.length > 1500) return false;
    this.frames.unshift(...frames);
    return true;
  }
  take() { return this.frames.splice(0, 3); }
  clear() { this.frames = []; }
}

// Join adjacent waiting phrases without touching the request in flight.
// Each clip stays below the endpoint's 16-second WAV limit.
export class ClipQueue {
  private clips: Int16Array[][] = [];
  private count = 0;
  put(frames: Int16Array[]) {
    if (this.count + frames.length > 3000) return false;
    const last = this.clips.at(-1);
    if (last && last.length + frames.length <= 740) last.push(...frames);
    else this.clips.push(frames);
    this.count += frames.length;
    return true;
  }
  next() {
    const clip = this.clips.shift();
    if (clip) this.count -= clip.length;
    return clip;
  }
}
