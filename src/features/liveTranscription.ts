import { Activity } from "./voiceAudio";
// The server mints an ephemeral, single-use token for this exact setup.
// Browser code never receives the durable Gemini key.
const base = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
const setup = { setup: {
  model: "models/gemini-transcribe-live-1",
  generationConfig: { responseModalities: ["TEXT"] },
  inputAudioTranscription: { languageCodes: [], mode: "SMART" },
} };

type Callbacks = {
  interim: (text: string, activity: number) => void;
  final: (text: string, endedActivity?: number) => void;
  failed: (unsent?: Int16Array[]) => void;
  expiring: () => void;
};

export class LiveTranscription {
  private socket?: WebSocket;
  private frames: Int16Array[] = [];
  private pre: Int16Array[] = [];
  private speaking = false;
  private readonly detector = new Activity();
  private quiet = 0;
  get accepting() { return this.ready && !this.closed && !this.wireEnded && !this.ending; }
  denied = false;
  private ready = false;
  private ending = false;
  private closed = false;
  private wireEnded = false;
  private streamOpen = false;
  private activity = 0;
  private awaitingFinals: number[] = [];
  private latestFinal = "";
  private finalizedActivity = 0;
  private finishPromise?: Promise<void>;
  private startTimer?: ReturnType<typeof setTimeout>;
  private finishTimer?: ReturnType<typeof setTimeout>;
  private stopTimer?: ReturnType<typeof setTimeout>;
  private rejectConnect?: () => void;
  private completeFinish?: () => void;
  private pendingMessages = Promise.resolve();
  sentAudio = false;
  constructor(private readonly callbacks: Callbacks) {}

  async connect(signal: AbortSignal) {
    // Older mobile browsers lack AbortSignal.any / AbortSignal.timeout.
    const requestController = new AbortController();
    const cancelRequest = () => requestController.abort();
    if (signal.aborted) cancelRequest();
    else signal.addEventListener("abort", cancelRequest, { once: true });
    const timeout = setTimeout(cancelRequest, 8500);
    let response: Response;
    try {
      response = await fetch("/api/dictate/live-token", {
        method: "POST", headers: { "X-Live-Dictation": "1" },
        signal: requestController.signal,
        cache: "no-store",
      });
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancelRequest);
    }
    if (!response.ok) {
      this.denied = response.status >= 400 && response.status < 500;
      throw Error("Live unavailable");
    }
    const { token, expiresAt } = await response.json();
    if (signal.aborted || this.closed || typeof token !== "string" ||
        !token.startsWith("auth_tokens/") || typeof expiresAt !== "number") throw Error("Live unavailable");
    await new Promise<void>((resolve, reject) => {
      const fail = () => {
        signal.removeEventListener("abort", fail);
        this.rejectConnect = undefined;
        this.stop();
        reject(Error("Live unavailable"));
      };
      this.rejectConnect = fail;
      const socket = this.socket = new WebSocket(base + "?access_token=" + encodeURIComponent(token));
      this.startTimer = setTimeout(fail, 8000);
      signal.addEventListener("abort", fail, { once: true });
      socket.onopen = () => {
        if (this.closed) return;
        socket.send(JSON.stringify(setup));
      };
      socket.onmessage = (event) => {
        if (this.closed || this.wireEnded) return;
        const activity = this.activity;
        // Binary frames from the provider may be Blob data. Process in order.
        this.pendingMessages = this.pendingMessages.then(async () => {
          if (this.closed) return;
          const raw = typeof event.data === "string" ? event.data :
            event.data instanceof Blob ? await event.data.text() :
            event.data instanceof ArrayBuffer ? new TextDecoder().decode(event.data) : "";
          if (this.closed || !raw) return;
          const m = JSON.parse(raw);
          if (m.setupComplete != null && !this.ready) {
            this.ready = true;
            clearTimeout(this.startTimer);
            signal.removeEventListener("abort", fail);
            this.rejectConnect = undefined;
            this.stopTimer = setTimeout(() => this.callbacks.expiring(), Math.max(0, Math.min(120000, expiresAt - Date.now() - 10000)));
            resolve();
          }
          if (!this.ready || this.closed) return;
          const content = m.serverContent;
          // The finalized text is cumulative in SMART mode. A turn marker
          // can belong to an earlier pause, not our most recent audioStreamEnd.
          if (typeof content?.interimInputTranscription?.text === "string")
            this.callbacks.interim(content.interimInputTranscription.text, activity);
          if (this.closed) return;
          const transcript = content?.inputTranscription?.text;
          if (typeof transcript === "string") {
            const words = transcript.trim();
            let endedActivity: number | undefined;
            if (words && words !== "[SILENCE]" && words !== this.latestFinal) {
              this.latestFinal = words;
              // This is only a local hint for recognizing an older preview,
              // not an acknowledgement or a condition for socket closure.
              endedActivity = (this.awaitingFinals[0] ?? Infinity) <= activity
                ? this.awaitingFinals.shift() : activity;
              this.finalizedActivity = Math.max(this.finalizedActivity, endedActivity ?? 0);
            }
            this.callbacks.final(transcript, endedActivity);
          }
          if (m.goAway && !this.ending && !this.wireEnded && !this.closed)
            this.callbacks.expiring();
        }).catch(() => this.endWire());
      };
      socket.onclose = socket.onerror = () => this.endWire();
    });
  }

  private send(value: object) {
    const socket = this.socket;
    if (this.closed || this.wireEnded || !this.ready || !socket) return false;
    // Never build an unbounded audio backlog on a slow/offline connection.
    if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 256000) {
      this.endWire();
      return false;
    }
    try { socket.send(JSON.stringify({ realtimeInput: value })); return true; }
    catch { this.endWire(); return false; }
  }

  private flush(force = false) {
    while ((this.frames.length >= 5 || (force && this.frames.length)) && !this.closed && !this.wireEnded) {
      const packet = this.frames.splice(0, 5);
      const bytes = new Uint8Array(packet.reduce((n, f) => n + f.length * 2, 0));
      const data = new DataView(bytes.buffer);
      let i = 0;
      for (const frame of packet)
        for (const sample of frame) { data.setInt16(i, sample, true); i += 2; }
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      if (this.send({ audio: { data: btoa(binary), mimeType: "audio/pcm;rate=16000" } }))
        this.streamOpen = this.sentAudio = true;
      else {
        this.frames.unshift(...packet);
        return;
      }
    }
  }

  push(frame: Int16Array) {
    if (!this.ready || this.closed || this.wireEnded || this.ending || !frame.length) return;
    const voiced = this.detector.detect(frame);
    if (!this.speaking) {
      if (!voiced) {
        this.pre.push(frame);
        if (this.pre.length > 12) this.pre.shift();
        return;
      }
      this.speaking = true;
      this.activity++;
      this.quiet = 0;
      this.frames.push(...this.pre);
      this.pre = [];
    }
    this.frames.push(frame);
    this.quiet = voiced ? 0 : this.quiet + 1;
    if (this.frames.length >= 4) this.flush(true);
    if (this.quiet >= this.detector.pauseFrames) {
      this.flush(true);
      this.endAudio();
      this.speaking = false;
      this.detector.end();
      this.quiet = 0;
    }
  }

  private endAudio() {
    if (!this.streamOpen || !this.send({ audioStreamEnd: true })) return;
    this.streamOpen = false;
    if (this.activity > this.finalizedActivity) this.awaitingFinals.push(this.activity);
  }

  // Keep the existing bounded drain. The protocol does not correlate
  // turnComplete / generationComplete with the final audioStreamEnd we sent.
  finish(receivedOnly = false) {
    if (this.finishPromise) {
      if (receivedOnly) this.endWire();
      return this.finishPromise;
    }
    if (this.closed || !this.ready) { this.stop(); return Promise.resolve(); }
    this.ending = true;
    clearTimeout(this.stopTimer);
    this.finishPromise = new Promise<void>((resolve) => {
      this.completeFinish = resolve;
      this.flush(true);
      if (!this.sentAudio) { this.stop(); return; }
      this.endAudio();
      if (receivedOnly) this.endWire();
      else if (!this.wireEnded) this.finishTimer = setTimeout(() => this.endWire(), 4000);
    });
    return this.finishPromise;
  }

  private endWire() {
    if (this.closed || this.wireEnded) return;
    this.wireEnded = true;
    if (!this.ready) { this.rejectConnect?.(); return; }
    // A final binary frame may already be queued for decoding when the
    // browser dispatches close. Block new input, then deliver accepted frames.
    if (this.socket) this.socket.onmessage = null;
    void this.pendingMessages.then(() => {
      if (this.closed) return;
      const report = !this.ending;
      const unsent = this.frames;
      this.stop();
      if (report) this.callbacks.failed(unsent);
    });
  }
  stop() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.startTimer); clearTimeout(this.finishTimer); clearTimeout(this.stopTimer);
    this.frames = []; this.pre = []; this.awaitingFinals = [];
    const reject = this.rejectConnect;
    this.rejectConnect = undefined;
    // Cancel the handshake promise as well as the actual socket.
    if (!this.ready && reject) reject();
    const socket = this.socket;
    this.socket = undefined;
    if (socket) {
      socket.onmessage = socket.onopen = socket.onclose = socket.onerror = null;
      try { socket.close(); } catch {}
    }
    const finish = this.completeFinish;
    this.completeFinish = undefined;
    finish?.();
  }
}
