import { useState, useEffect, useRef } from "react";
import { Mic, MicOff, AudioLines, LoaderCircle } from "lucide-react";
import type { Editor } from "../editor/Editor";
import { destination, phrases, wave } from "../features/dictation";
import { Activity, ClipQueue, PendingAudio } from "../features/voiceAudio";
import { LiveTranscription } from "../features/liveTranscription";
import { liveDestination } from "../features/liveDestination";
import s from "./Board.module.css";

import { useMicrophone, changeMic, autoStart, type Mode } from "../features/microphone";
type Phase = "idle" | "starting" | "listening" | "writing" | "paused" | "reconnecting";
type LiveDrain = { id: string; scope: string; cancel: () => void; closeInput: () => Promise<void> };

export function Voice({ e, liveEnabled = false }: { e: Editor; liveEnabled?: boolean }) {
  const mic = useMicrophone();
  const mode = mic.mode;
  const [grant, permit] = useState("");
  const [visible, setVisible] = useState(true);
  const [status, setStatus] = useState<{ session: string; value: Phase }>();
  const [attempt, retry] = useState(0);
  const [prompt, setPrompt] = useState(false);

  const silenced = useRef("");
  const generation = useRef(0);
  const liveConnection = useRef<LiveTranscription | undefined>(undefined);
  const liveDrain = useRef<LiveDrain | undefined>(undefined);
  const stopLive = useRef<(() => void) | undefined>(undefined);
  const row = e.state.edit ?? (e.ids.size === 1 ? e.selected[0] : undefined);
  const eligible =
    visible &&
    e.ready &&
    !e.walking &&
    !e.state.popup &&
    e.state.tool === "select" &&
    row &&
    !row.portal &&
    !row.locked &&
    ["note", "text", "image"].includes(row.kind)
      ? row
      : undefined;
  const scope = e.board.id + "/" + e.pid;
  const id = eligible?.id;
  const token = id ? scope + "/" + id : "";
  const editing = !!e.state.edit;
  const granted = !!token && (grant === token || (editing && grant === token + "/edit"));
  if (grant && !granted) permit("");
  const automatic = eligible && autoStart(mic, eligible.kind, editing, !!e.state.editArea);
  const target = automatic || granted ? eligible : undefined;
  const enabled = !!target;
  function startHere() {
    if (eligible) {
      silenced.current = "";
      permit(token + (editing ? "/edit" : ""));
      retry(n => n + 1);
    } else e.message("Draw a text area, double-click to edit, or select an item and tap the mic.");
  }
  const sessionKey = JSON.stringify([scope, id, mode, attempt, liveEnabled, enabled]);
  const phase = status?.session === sessionKey ? status.value : "idle";
  function choose(next: Mode) {
    changeMic({ mode: next });
    setPrompt(false);
    if (next === "off") permit("");
  }
  useEffect(() => {
    const invalidate = () => {
      generation.current++;
      liveDrain.current?.cancel();
    };
    const hide = () => {
      invalidate();
      permit("");
      setVisible(false);
    };
    const cancelDrain = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !ev.isComposing) liveDrain.current?.cancel();
    };
    const show = () => setVisible(!document.hidden);
    const stopMoving = (ev: PointerEvent) => {
      if (ev.target === e.top) permit("");
    };
    window.addEventListener("pointerdown", stopMoving, true);
    window.addEventListener("blur", hide);
    window.addEventListener("focus", show);
    const visibility = () => (document.hidden ? hide() : show());
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    window.addEventListener("keydown", cancelDrain, true);
    return () => {
      invalidate();
      window.removeEventListener("pointerdown", stopMoving, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("focus", show);
      window.removeEventListener("keydown", cancelDrain, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, [e]);
  useEffect(() => {
    const setPhase = (value: Phase) => setStatus({ session: sessionKey, value });
    const pending = liveDrain.current;
    if (pending && (pending.id !== id || pending.scope !== scope)) pending.cancel();
    if (mode !== "on" || !target) return;
    // Refocusing the window or reselecting this item must not undo an idle stop.
    if (silenced.current === token) {
      setPhase("paused");
      return;
    }
    const targetId = target.id;
    // A blank area becomes a selected shape at the first committed phrase.
    // Carry this recording across that transition only, never a later selection.
    const promote = () => { if (!closed && !discard && e.state.editArea) permit(token); };
    const write = destination(e, target, promote);
    const liveWrite = liveDestination(e, target, promote, mic.animate && !e.prefs.reduced);
    const session = new AbortController();
    let reconnectTimer: number | undefined, timer: number | undefined;
    let live: LiveTranscription | undefined, liveReady = false;
    let backlogDone: (() => void) | undefined;
    let ownDrain: LiveDrain | undefined;
    const epoch = generation.current;
    let closed = false,
      discard = false;
    let ctx: AudioContext | undefined,
      stream: MediaStream | undefined,
      node: AudioWorkletNode | undefined;
    const clips = new ClipQueue();
    const waiting = new PendingAudio();
    const input = new Activity();
    let lastSpeech = performance.now(), previousVoice = false;
    let idleTimer: number | undefined;
    function checkIdle() {
      if (closed || stopping) return;
      const left = mic.seconds * 1000 - (performance.now() - lastSpeech);
      if (left > 0) {
        idleTimer = window.setTimeout(checkIdle, left);
        return;
      }
      silenced.current = token;
      if (live) stopFromControl();
      else dispose(false, true);
      setPhase("paused");
      e.message("Microphone off after " + mic.seconds + " seconds of silence. Tap to resume.");
    }
    let writing = false, retries = 0, stopping = false, rotating = false;
    let pump: number | undefined;
    const valid = () => !discard && epoch === generation.current &&
      e.board.id + "/" + e.pid === scope;
    const liveValid = () => valid() && liveWrite.valid();
    const fail = (error: string) => {
      if (!valid()) return;
      e.message(error);
      if (!closed) {
        setPhase("paused");
        dispose(true);
      }
    };
    let formattingTimer: number | undefined, formatting: AbortController | undefined;
    let lastRequested = "";
    function cancelFormatting() {
      window.clearTimeout(formattingTimer);
      formatting?.abort();
      formatting = undefined;
    }
    function scheduleFormatting() {
      cancelFormatting();
      const source = liveWrite.source();
      if (!source || source.length > 6000 || source === lastRequested || liveWrite.hasDraft()) return;
      // Keep the raw SMART final saved. Format this session's confirmed span
      // only, after a pause. An edit or a new speech event supersedes it.
      formattingTimer = window.setTimeout(async () => {
        if (!liveValid() || liveWrite.hasDraft() || (closed && liveDrain.current !== ownDrain)) return;
        lastRequested = source;
        const job = formatting = new AbortController();
        const limit = window.setTimeout(() => job.abort(), 2600);
        try {
          const response = await fetch("/api/dictate/format", {
            method: "POST", headers: { "X-Live-Dictation": "1", "Content-Type": "text/plain;charset=UTF-8" },
            body: source, signal: job.signal, cache: "no-store",
          });
          if (!response.ok) return;
          const result = await response.json();
          if (formatting === job && !job.signal.aborted && liveValid() &&
              (!closed || liveDrain.current === ownDrain) && typeof result.text === "string")
            liveWrite.format(source, result.text);
        } catch { /* Formatting is optional. The confirmed transcript is already saved. */ }
        finally { window.clearTimeout(limit); if (formatting === job) formatting = undefined; }
      }, closed ? 0 : 1100);
    }
    async function sendClips() {
      if (writing) return;
      writing = true;
      if (!closed) setPhase("writing");
      try {
        while (valid()) {
          const frames = clips.next();
          if (!frames || (!e.byId.has(targetId) && e.state.edit?.id !== targetId)) break;
          const request = new AbortController();
          const abort = () => request.abort();
          session.signal.addEventListener("abort", abort, { once: true });
          const timeout = window.setTimeout(abort, 24000);
          try {
            const result = await fetch("/api/dictate", {
              method: "POST", headers: { "Content-Type": "audio/wav" },
              body: wave(frames), signal: request.signal,
            });
            const data = await result.json();
            if (!result.ok) {
              fail(data.error || "Voice typing paused. Try again.");
              return;
            }
            if (valid() && typeof data.text === "string" && data.text) {
              if (mic.animate && !e.prefs.reduced && !closed && liveValid() && target && target.kind !== "image" &&
                  !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                const preview = liveDestination(e, target);
                if (preview.interim(data.text)) {
                  const duration = Math.min(230, (data.text.split(/\s+/).length - 1) * 36);
                  if (duration) await new Promise(resolve => window.setTimeout(resolve, duration));
                }
                preview.clear();
              }
              if (valid() && (e.byId.has(targetId) || e.state.edit?.id === targetId)) write(data.text);
            }
          } finally {
            window.clearTimeout(timeout);
            session.signal.removeEventListener("abort", abort);
          }
        }
      } catch {
        fail("Voice typing lost its connection. Please try again.");
      } finally {
        writing = false;
        if (!closed) setPhase("listening");
      }
    }
    const detector = phrases((frames) => {
      if (!valid()) return;
      if (!clips.put(frames)) {
        e.message("A minute of speech is waiting. Finishing queued phrases. Repeat the last phrase.");
        setPhase("paused");
        dispose();
        return;
      }
      void sendClips();
    });
    function settleLive(keepDraft: boolean) {
      cancelFormatting();
      if (liveValid() && liveWrite.hasDraft()) {
        if (keepDraft && mic.keep) {
          const result = liveWrite.finishDraft();
          if (result === "saved") e.message("Kept the last live words. Check them for accuracy.");
          else if (result === "conflict") e.message("The text changed, so the unconfirmed words were not saved.");
        } else e.message("Voice stopped before the last words were confirmed.");
      }
      liveWrite.clear();
    }
    function dispose(cancel = false, keepDraft = false) {
      if (cancel) cancelFormatting();
      if (closed) {
        if (cancel) {
          discard = true;
          session.abort();
          live?.stop();
          if (liveConnection.current === live) liveConnection.current = undefined;
          if (liveDrain.current === ownDrain) liveDrain.current = undefined;
          liveWrite.clear();
        }
        return;
      }
      closed = true;
      const release = backlogDone;
      if (release && liveDrain.current === ownDrain) liveDrain.current = undefined;
      discard = cancel;
      window.clearTimeout(pump);
      window.clearTimeout(idleTimer);
      waiting.clear();
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(timer);
      if (live) {
        const connection = live;
        if (cancel || !liveReady) {
          session.abort();
          connection.stop();
          if (liveConnection.current === connection) liveConnection.current = undefined;
          settleLive(keepDraft);
          release?.();
        } else {
          // Disconnect the microphone now; allow received text to settle on
          // this destination only. A new capture can drain accepted frames
          // without waiting through the rest of the provider window.
          const completed = connection.finish().then(() => {
            release?.();
            if (liveDrain.current !== ownDrain) return;
            liveDrain.current = undefined;
            if (liveConnection.current === connection) liveConnection.current = undefined;
            settleLive(keepDraft);
          });
          ownDrain = liveDrain.current = {
            id: targetId, scope,
            cancel: () => dispose(true),
            closeInput: () => { void connection.finish(true); return completed; },
          };
        }
      } else if (!cancel) detector.flush();
      else session.abort();
      node?.disconnect();
      if (node) node.port.onmessage = null;
      stream?.getTracks().forEach((t) => t.stop());
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
    }
    const stopFromControl = () => {
      if (!live) return;
      if (liveReady && live.accepting && waiting.size) {
        // Stop capture immediately. Allow only the existing connection to
        // consume the bounded backlog. A selection change cancels the drain.
        stopping = true;
        stream?.getTracks().forEach(track => track.stop());
        let release!: () => void;
        const drained = new Promise<void>(resolve => { release = resolve; });
        backlogDone = release;
        ownDrain = liveDrain.current = {
          id: targetId, scope, cancel: () => dispose(true),
          closeInput: () => { dispose(false, true); return drained; },
        };
        flushWaiting();
      } else {
        if (waiting.size && !liveReady) e.message("Stopped before buffered speech could be sent.");
        dispose(false, true);
      }
    };
    stopLive.current = stopFromControl;
    function cancel(ev: KeyboardEvent) {
      if (ev.key === "Escape" && !ev.isComposing) {
        dispose(true);
        setPhase("idle");
      }
    }
    window.addEventListener("keydown", cancel, true);
    function deliver(frame: Int16Array) {
      // Require two consecutive 20 ms frames so an isolated click won't reset the timer.
      const voiced = input.detect(frame);
      if (voiced && previousVoice) lastSpeech = performance.now();
      previousVoice = voiced;
      if (!live) detector.push(frame);
      else if (liveReady && live.accepting && !waiting.size) live.push(frame);
      else if (!waiting.add(frame)) {
        e.message("Voice connection stalled. Check the last words and tap the mic to resume.");
        setPhase("paused");
        dispose(false, true);
      }
    }
    function flushWaiting() {
      window.clearTimeout(pump);
      if (closed || !liveValid() || document.hidden) return;
      if (!live) {
        while (waiting.size && !closed) for (const frame of waiting.take()) detector.push(frame);
      } else if (liveReady && live.accepting) {
        const next = waiting.take();
        while (next.length && live.accepting) live.push(next.shift()!);
        if (next.length) waiting.prepend(next);
      } else return;
      if (waiting.size) pump = window.setTimeout(flushWaiting, 20);
      else if (stopping) dispose(false, true);
    }
    function reconnect(denied = false) {
      if (closed || !liveValid()) return;
      liveReady = false;
      if (denied || !mic.reconnect || retries >= 3) {
        e.message("Live voice unavailable. Check the last words and tap the mic to resume.");
        setPhase("paused");
        dispose(false, true);
        return;
      }
      setPhase("reconnecting");
      const delay = 550 * (1 << retries++);
      reconnectTimer = window.setTimeout(() => {
        if (!closed && liveValid() && !document.hidden) void connectLive(true);
      }, delay);
    }
    async function renew(connection: LiveTranscription) {
      if (closed || stopping || rotating || live !== connection) return;
      rotating = true;
      liveReady = false;
      setPhase("reconnecting");
      await connection.finish();
      rotating = false;
      if (closed || !liveValid() || live !== connection || document.hidden) return;
      liveWrite.restart();
      retries = 0;
      await connectLive(true);
    }
    function batchFallback() {
      live = undefined;
      liveConnection.current = undefined;
      liveReady = false;
      liveWrite.clear();
      e.message("Live voice typing is unavailable. Using the original voice transcription.");
      setPhase("listening");
      flushWaiting();
    }
    async function connectLive(recovery: boolean) {
      liveConnection.current?.stop();
      const candidate = new LiveTranscription({
        interim(text, activity) {
          if (live === candidate) cancelFormatting();
          if (live === candidate && liveValid() && !liveWrite.interim(text, activity))
            fail("Text changed while dictating. Select it again to resume.");
        },
        final(text, endedActivity) {
          if (live !== candidate || !liveValid()) return;
          if (!liveWrite.final(text, endedActivity)) fail("Text changed while dictating. Select it again to resume.");
          else if (mic.polish) scheduleFormatting();
        },
        failed(unsent = []) {
          if (closed || live !== candidate) return;
          if (stopping) { liveReady = false; dispose(false, true); return; }
          if (!waiting.prepend(unsent)) { reconnect(true); return; }
          if (!recovery && !candidate.sentAudio) { batchFallback(); return; }
          liveWrite.restart();
          reconnect();
        },
        expiring() { void renew(candidate); },
      });
      live = candidate;
      liveConnection.current = candidate;
      try {
        await candidate.connect(session.signal);
        if (closed || live !== candidate || !liveValid() || document.hidden) {
          candidate.stop();
          return;
        }
        liveReady = true;
        setPhase("listening");
        flushWaiting();
      } catch {
        candidate.stop();
        if (closed || session.signal.aborted || live !== candidate) return;
        if (recovery) reconnect(candidate.denied);
        else batchFallback();
      }
    }
    async function start() {
      if (closed) return;
      if (document.hidden) { setVisible(false); return; }
      if (e.gesture) {
        timer = window.setTimeout(start, 100);
        return;
      }
      setPhase("starting");
      try {
        // Let an immediately restarted mic claim the same note only after
        // its preceding connection has delivered all already-received text.
        const drain = liveDrain.current;
        if (drain) {
          await drain.closeInput();
          if (closed || document.hidden || !liveValid()) return;
        }
        if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
          fail("Open in Chrome or Safari with microphone access.");
          return;
        }
        ctx = new AudioContext();
        const context = ctx;
        void context.resume().catch(() => {});
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: mic.device ? { exact: mic.device } : undefined,
            noiseSuppression: mic.noise,
            echoCancellation: mic.echo,
            autoGainControl: mic.gain,
          },
        });
        if (closed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        await context.audioWorklet.addModule("/voice-input.js");
        if (closed) return;
        if (context.state !== "running") {
          fail("Tap the mic to resume voice typing.");
          return;
        }
        const source = context.createMediaStreamSource(stream);
        node = new AudioWorkletNode(context, "voice-input");
        node.port.onmessage = (ev) => {
          if (!closed && !stopping && !document.hidden) deliver(ev.data);
        };
        source.connect(node);
        node.connect(context.destination);
        stream.getAudioTracks()[0].onended = () => {
          if (!closed && !stopping) fail("Microphone disconnected.");
        };
        lastSpeech = performance.now();
        checkIdle();
        // Capture first so speech during token setup is available in either mode.
        if (liveEnabled && mic.live) void connectLive(false);
        else setPhase("listening");
      } catch (err) {
        if (!closed)
          fail(
            err instanceof DOMException && err.name === "NotAllowedError"
              ? "Microphone blocked. Allow microphone access and tap the mic again."
              : "Could not start the microphone. Check your browser permissions.",
          );
      }
    }
    timer = window.setTimeout(start, e.state.editArea ? 0 : 120);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", cancel, true);
      if (stopLive.current === stopFromControl) stopLive.current = undefined;
      // A click-away, unmount, or destination change is not a request to
      // save speculative Live words. Intentional stops have already drained.
      if (!closed && !stopping) dispose(!!live);
    };
    // Track the destination by ID, not by object identity on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e, id, mode, scope, liveEnabled, attempt, sessionKey, mic, enabled]);
  const active = phase === "listening" || phase === "writing";
  const busy = phase === "writing" || phase === "starting" || phase === "reconnecting";
  const Icon =
    mode === "off"
      ? MicOff
      : busy
        ? LoaderCircle
        : active
          ? AudioLines
          : Mic;
  const label = phase === "paused" ? "Resume voice typing" :
    phase === "reconnecting" ? "Reconnecting · Turn off voice typing" :
    mode === "off"
      ? "Enable voice typing"
      : phase === "writing"
        ? "Transcribing · Turn off voice typing"
        : active
          ? "Listening · Turn off voice typing"
          : phase === "starting"
            ? "Starting microphone"
            : mode === "ask"
              ? "Set up voice typing"
              : eligible ? "Start dictation here" : "Voice typing ready";
  const ask =
    mode === "ask" &&
    !e.state.popup &&
    !e.state.showStyles &&
    (prompt || !!target);
  return (
    <div
      className={s.voice}
      data-voice-control=""
      data-voice-area={
        mode === "on" && !!target && !!e.state.editArea ? phase : undefined
      }
      onPointerDown={(ev) => ev.preventDefault()}
    >
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-pressed={active || busy}
        data-live={active}
        onClick={() => {
          if (mode === "ask") {
            if (ask) choose("off");
            else {
              if (e.state.showStyles) e.ui.setState({ showStyles: false });
              setPrompt(true);
            }
          } else if (mode === "off") {
            choose("on");
            startHere();
          } else if (phase === "idle" && eligible) startHere();
          else if (phase === "paused") startHere();
          else {
            stopLive.current?.();
            choose("off");
          }
        }}
      >
        <Icon
          className={
            busy ? s.syncBusy : undefined
          }
        />
      </button>
      {ask && (
        <div className={s.voiceAsk} role="group" aria-label="Voice typing">
          <strong>Type by speaking</strong>
          <p>
            Choose when recording starts in Settings → Microphone. {liveEnabled && mic.live
              ? "Gemini transcribes your speech and formats the dictated text. If live voice is unavailable, it receives audio clips. Free-tier audio may be reviewed by Google; avoid sensitive information."
              : "Audio goes to Gemini as clips."}
          </p>
          <div>
            <button onClick={() => choose("off")}>Turn off</button>
            <button
              className={s.blue}
              onClick={() => {
                choose("on");
                startHere();
              }}
            >
              Enable mic
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
