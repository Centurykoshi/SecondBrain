// The server mints an ephemeral, single-use token for this exact setup.
// Browser code never receives the durable Gemini key.
const base = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
const setup = { setup: {
  model: "models/gemini-transcribe-live-1",
  generationConfig: { responseModalities: ["TEXT"] },
  inputAudioTranscription: { languageCodes: [], mode: "SMART" },
} };

type Callbacks = {
  interim: (text: string) => void;
  final: (text: string) => void;
  failed: () => void;
  expiring: () => void;
};

export class LiveTranscription {
  private socket?: WebSocket;
  private frames: Int16Array[] = [];
  private pre: Int16Array[] = [];
  private speaking = false;
  private quiet = 0;
  private ready = false;
  private ending = false;
  private closed = false;
  private settling = false;
  private endingFinal = false;
  private endingTurn = false;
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
    if (!response.ok) throw Error("Live unavailable");
    const { token, expiresAt } = await response.json();
    if (signal.aborted || this.closed || typeof token !== "string" ||
        !token.startsWith("auth_tokens/") || typeof expiresAt !== "number") throw Error("Live unavailable");
    await new Promise<void>((resolve, reject) => {
      const fail = () => { this.stop(); reject(Error("Live unavailable")); };
      this.rejectConnect = fail;
      const socket = this.socket = new WebSocket(base + "?access_token=" + encodeURIComponent(token));
      this.startTimer = setTimeout(fail, 8000);
      signal.addEventListener("abort", fail, { once: true });
      socket.onopen = () => {
        if (this.closed) return;
        socket.send(JSON.stringify(setup));
      };
      socket.onmessage = (event) => {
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
          if (!this.ending && typeof content?.interimInputTranscription?.text === "string")
            this.callbacks.interim(content.interimInputTranscription.text);
          if (typeof content?.inputTranscription?.text === "string") {
            this.callbacks.final(content.inputTranscription.text);
            if (this.ending) this.endingFinal = true;
          }
          if (this.ending && (content?.turnComplete || content?.generationComplete))
            this.endingTurn = true;
          if (this.ending && this.endingFinal && this.endingTurn) this.stop();
          else if (m.goAway && !this.ending) this.callbacks.expiring();

        }).catch(() => this.unexpected());
      };
      socket.onclose = () => {
        if (this.closed) return;
        if (!this.ready) fail();
        else this.unexpected();
      };
      socket.onerror = () => {
        if (this.closed) return;
        if (!this.ready) fail();
        else this.unexpected();
      };
    });
  }

  private send(value: object) {
    const socket = this.socket;
    if (this.closed || !this.ready || !socket || socket.readyState !== WebSocket.OPEN) return false;
    // Never build an unbounded audio backlog on a slow/offline connection.
    if (socket.bufferedAmount > 256000) { this.unexpected(); return false; }
    try { socket.send(JSON.stringify({ realtimeInput: value })); return true; }
    catch { this.unexpected(); return false; }
  }

  private flush(force = false) {
    while ((this.frames.length >= 5 || (force && this.frames.length)) && !this.closed) {
      const packet = this.frames.splice(0, 5);
      const bytes = new Uint8Array(packet.reduce((n, f) => n + f.length * 2, 0));
      const data = new DataView(bytes.buffer);
      let i = 0;
      for (const frame of packet)
        for (const sample of frame) { data.setInt16(i, sample, true); i += 2; }
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      if (this.send({ audio: { data: btoa(binary), mimeType: "audio/pcm;rate=16000" } }))
        this.sentAudio = true;
    }
  }

  push(frame: Int16Array) {
    if (!this.ready || this.closed || this.ending || !frame.length) return;
    let sum = 0;
    for (const x of frame) sum += x * x;
    const voiced = Math.sqrt(sum / frame.length) > 300;
    if (!this.speaking) {
      if (!voiced) {
        this.pre.push(frame);
        if (this.pre.length > 12) this.pre.shift();
        return;
      }
      this.speaking = true;
      this.quiet = 0;
      this.frames.push(...this.pre);
      this.pre = [];
    }
    this.frames.push(frame);
    this.quiet = voiced ? 0 : this.quiet + 1;
    if (this.frames.length >= 5) this.flush();
    if (this.quiet >= 36) {
      this.flush(true);
      this.send({ audioStreamEnd: true });
      this.speaking = false;
      this.quiet = 0;
    }
  }

  // Normal stop finishes one turn without replaying any audio to another API.
  finish() {
    if (this.closed || this.settling || !this.ready) { this.stop(); return Promise.resolve(); }
    this.ending = this.settling = true;
    return new Promise<void>((resolve) => {
      this.completeFinish = resolve;
      this.flush(true);
      if (this.sentAudio) this.send({ audioStreamEnd: true });
      else { this.stop(); return; }
      this.finishTimer = setTimeout(() => this.stop(), 4000);
    });
  }

  private unexpected() {
    if (this.closed) return;
    if (!this.ready) { this.rejectConnect?.(); return; }
    const report = !this.ending;
    this.stop();
    if (report) this.callbacks.failed();
  }
  stop() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.startTimer); clearTimeout(this.finishTimer); clearTimeout(this.stopTimer);
    this.frames = []; this.pre = [];
    const reject = this.rejectConnect;
    this.rejectConnect = undefined;
    // Cancel the handshake promise as well as the actual socket.
    if (!this.ready && reject) reject();
    const socket = this.socket;
    if (socket) {
      socket.onmessage = socket.onopen = socket.onclose = socket.onerror = null;
      try { socket.close(); } catch {}
    }
    this.completeFinish?.();
  }
}
