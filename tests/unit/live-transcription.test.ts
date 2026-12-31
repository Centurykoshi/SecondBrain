import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveTranscription } from "../../src/features/liveTranscription";

type Input = { setup?: unknown; realtimeInput?: { audio?: unknown; audioStreamEnd?: boolean } };

class TestSocket {
  static OPEN = 1;
  static latest: TestSocket;
  readyState = TestSocket.OPEN;
  bufferedAmount = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string | Blob }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: Input[] = [];

  constructor() {
    TestSocket.latest = this;
    queueMicrotask(() => this.onopen?.());
  }
  send(raw: string) {
    const message: Input = JSON.parse(raw);
    this.sent.push(message);
    if (message.setup) this.receive({ setupComplete: {} });
  }
  receive(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
  receiveBlob(blob: Blob) { this.onmessage?.({ data: blob }); }
  close() { this.readyState = 3; }
  remoteClose() { this.close(); this.onclose?.(); }
  get ends() { return this.sent.filter(({ realtimeInput }) => realtimeInput?.audioStreamEnd).length; }
}

const frame = new Int16Array(320).fill(1800);
const silence = new Int16Array(320);
function voice(session: LiveTranscription) { for (let i = 0; i < 7; i++) session.push(frame); }
function pause(session: LiveTranscription) { for (let i = 0; i < 36; i++) session.push(silence); }

const final = (text: string, turnComplete = false) => ({ serverContent: { inputTranscription: { text }, turnComplete } });
const interim = (text: string) => ({ serverContent: { interimInputTranscription: { text } } });
const marker = { serverContent: { generationComplete: true } };
const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const sessions: LiveTranscription[] = [];

async function open() {
  const callbacks = { final: vi.fn(), interim: vi.fn(), failed: vi.fn(), expiring: vi.fn() };
  const session = new LiveTranscription(callbacks);
  sessions.push(session);
  await session.connect(new AbortController().signal);
  return { session, socket: TestSocket.latest, callbacks };
}

function delayedFrame(message: object) {
  let release!: () => void;
  const pause = new Promise<void>((resolve) => { release = resolve; });
  const raw = JSON.stringify(message);
  const blob = new Blob([raw]);
  vi.spyOn(blob, "text").mockImplementation(async () => { await pause; return raw; });
  return { blob, release };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", TestSocket);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
    token: "auth_tokens/unit-test-only",
    expiresAt: Date.now() + 600000,
  }))));
});
afterEach(() => {
  for (const session of sessions.splice(0)) session.stop();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Gemini Live transcription tail", () => {
  it.each([false, true])("drains the last sentence despite a prior turn marker; combined=%s", async (combined) => {
    const { session, socket, callbacks } = await open();
    voice(session);
    socket.receive(interim("Open the notebook"));
    pause(session);
    voice(session);
    const done = session.finish();
    expect(session.finish()).toBe(done);
    expect(socket.ends).toBe(2);

    await advance(50);
    if (!combined) socket.receive(marker);
    await advance(34);
    socket.receive(final("Open the notebook.", combined));
    await advance(0);
    expect(callbacks.final).toHaveBeenCalledWith("Open the notebook.", 1);
    expect(socket.readyState).toBe(TestSocket.OPEN);

    await advance(436);
    socket.receive(interim("Write the headline"));
    socket.receive(final("Open the notebook. Write the headline."));
    await advance(0);
    expect(callbacks.interim).toHaveBeenLastCalledWith("Write the headline", 2);
    expect(callbacks.final).toHaveBeenLastCalledWith("Open the notebook. Write the headline.", 2);
    await advance(3480);
    await done;
    expect(socket.readyState).toBe(3);
    expect(callbacks.failed).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not send a second stream end after a silence", async () => {
    const { session, socket } = await open();
    voice(session);
    pause(session);
    expect(socket.ends).toBe(1);
    const done = session.finish();
    expect(socket.ends).toBe(1);
    await advance(4000);
    await done;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("delivers a received binary final before notifying about a remote close", async () => {
    const { session, socket, callbacks } = await open();
    voice(session);
    const { blob, release } = delayedFrame(final("Already received."));
    socket.receiveBlob(blob);
    await advance(0);
    socket.remoteClose();
    socket.receive(final("Not received."));
    expect(callbacks.failed).not.toHaveBeenCalled();
    release();
    await advance(0);
    expect(callbacks.final).toHaveBeenCalledExactlyOnceWith("Already received.", 1);
    expect(callbacks.failed).toHaveBeenCalledTimes(1);
    expect(callbacks.final.mock.invocationCallOrder[0]).toBeLessThan(callbacks.failed.mock.invocationCallOrder[0]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancellation rejects a queued final, whereas explicit fast handoff drains it", async () => {
    const canceled = await open();
    voice(canceled.session);
    const first = delayedFrame(final("Ignore after cancel."));
    canceled.socket.receiveBlob(first.blob);
    await advance(0);
    canceled.session.stop();
    first.release();
    await advance(0);
    expect(canceled.callbacks.final).not.toHaveBeenCalled();
    expect(canceled.callbacks.failed).not.toHaveBeenCalled();

    const handoff = await open();
    voice(handoff.session);
    const second = delayedFrame(final("Keep what arrived."));
    handoff.socket.receiveBlob(second.blob);
    const done = handoff.session.finish();
    expect(handoff.session.finish(true)).toBe(done);
    handoff.socket.receive(final("Not admitted."));
    second.release();
    await advance(0);
    await done; // no clock advance or second socket handshake required
    expect(handoff.callbacks.final).toHaveBeenCalledExactlyOnceWith("Keep what arrived.", 1);
    expect(handoff.callbacks.failed).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
