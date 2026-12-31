import { useState, useEffect, useRef } from "react";
import { Mic, MicOff, AudioLines, LoaderCircle } from "lucide-react";
import type { Editor } from "../editor/Editor";
import { destination, phrases, wave } from "../features/dictation";
import { LiveTranscription } from "../features/liveTranscription";
import { liveDestination } from "../features/liveDestination";
import s from "./Board.module.css";

const key = "second-brain:voice-v1";
type Mode = "ask" | "on" | "off";
type Phase = "idle" | "starting" | "listening" | "writing" | "paused" | "reconnecting";
type LiveDrain = { id: string; scope: string; cancel: () => void; closeInput: () => Promise<void> };

export function Voice({ e, liveEnabled = false }: { e: Editor; liveEnabled?: boolean }) {
  const [mode, setMode] = useState<Mode>("ask");
  const [visible, setVisible] = useState(true);
  const [phase, setPhase] = useState<Phase>("idle");
  const [attempt, retry] = useState(0);
  const [prompt, setPrompt] = useState(false);

  const generation = useRef(0);
  const liveConnection = useRef<LiveTranscription | undefined>(undefined);
  const liveDrain = useRef<LiveDrain | undefined>(undefined);
  const stopLive = useRef<(() => void) | undefined>(undefined);
  const row = e.state.edit ?? (e.ids.size === 1 ? e.selected[0] : undefined);
  const target =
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
  const id = target?.id;
  const scope = e.board.id + "/" + e.pid;
  function choose(next: Mode) {
    setMode(next);
    setPrompt(false);
    try {
      localStorage.setItem(key, next);
    } catch {}
  }
  useEffect(() => {
    try {
      const v = localStorage.getItem(key);
      if (v === "on" || v === "off") setMode(v);
    } catch {}
    const hide = () => {
      generation.current++;
      liveDrain.current?.cancel();
      setVisible(false);
    };
    const cancelDrain = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !ev.isComposing) liveDrain.current?.cancel();
    };
    const show = () => setVisible(!document.hidden);
    const visibility = () => (document.hidden ? hide() : show());
    visibility();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    window.addEventListener("keydown", cancelDrain, true);
    return () => {
      generation.current++;
      liveDrain.current?.cancel();
      window.removeEventListener("keydown", cancelDrain, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, []);
  useEffect(() => {
    setPhase("idle");
    const pending = liveDrain.current;
    if (pending && (pending.id !== id || pending.scope !== scope)) pending.cancel();
    if (mode !== "on" || !target) return;
    const targetId = target.id;
    const write = destination(e, target);
    const liveWrite = liveDestination(e, target);
    const session = new AbortController();
    let reconnectTimer: number | undefined;
    let live: LiveTranscription | undefined, liveReady = false;
    let ownDrain: LiveDrain | undefined;
    const epoch = generation.current;
    let closed = false,
      discard = false;
    let ctx: AudioContext | undefined,
      stream: MediaStream | undefined,
      node: AudioWorkletNode | undefined;
    let chain = Promise.resolve(),
      queued = 0;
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
    const detector = phrases((frames) => {
      if (!valid()) return;
      if (queued >= 3) {
        fail("Transcription is falling behind. Pause and try again.");
        return;
      }
      queued++;
      if (!closed) setPhase("writing");
      chain = chain
        .then(async () => {
          if (!valid() || (!e.byId.has(target.id) && e.state.edit?.id !== target.id)) return;
          const result = await fetch("/api/dictate", {
            method: "POST",
            headers: { "Content-Type": "audio/wav" },
            body: wave(frames),
            signal: AbortSignal.timeout(24000),
          });
          const data = await result.json();
          if (!result.ok) {
            fail(data.error || "Voice typing paused. Try again.");
            return;
          }
          if (valid() && data.text && (e.byId.has(target.id) || e.state.edit?.id === target.id)) write(data.text);
        })
        .catch(() =>
          fail("Voice typing lost its connection. Please try again."),
        )
        .finally(() => {
          queued--;
          if (!closed && !queued) setPhase("listening");
        });
    });
    function settleLive(keepDraft: boolean) {
      if (liveValid() && liveWrite.hasDraft()) {
        if (keepDraft) {
          const result = liveWrite.finishDraft();
          if (result === "saved") e.message("Kept the last live words. Check them for accuracy.");
          else if (result === "conflict") e.message("The text changed, so the unconfirmed words were not saved.");
        } else e.message("Voice stopped before the last words were confirmed.");
      }
      liveWrite.clear();
    }
    function dispose(cancel = false, keepDraft = false) {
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
      discard = cancel;
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(timer);
      if (live) {
        const connection = live;
        if (cancel || !liveReady) {
          session.abort();
          connection.stop();
          if (liveConnection.current === connection) liveConnection.current = undefined;
          settleLive(keepDraft);
        } else {
          // Disconnect the microphone now; allow received text to settle on
          // this destination only. A new capture can drain accepted frames
          // without waiting through the rest of the provider window.
          const completed = connection.finish().then(() => {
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
    const stopFromControl = () => { if (live) dispose(false, true); };
    stopLive.current = stopFromControl;
    function cancel(ev: KeyboardEvent) {
      if (ev.key === "Escape" && !ev.isComposing) {
        dispose(true);
        setPhase("idle");
      }
    }
    window.addEventListener("keydown", cancel, true);
    async function connectLive(recovery: boolean) {
      // Close any previously draining session before connecting another.
      liveConnection.current?.stop();
      const candidate = new LiveTranscription({
        interim(text, activity) {
          if (liveValid() && !liveWrite.interim(text, activity)) {
            fail("Text changed while dictating. Select it again to resume.");
          }
        },
        final(text, endedActivity) {
          if (liveValid() && !liveWrite.final(text, endedActivity)) {
            fail("Text changed while dictating. Select it again to resume.");
          }
        },
        failed() {
          if (closed || live !== candidate) return;
          // A socket may disconnect after setup while the microphone
          // is still silent. Only allow the original path before PCM.
          if (recovery) {
            fail("Connection lost again. Tap the mic to resume." +
              (liveWrite.hasDraft() ? " Unconfirmed words were not saved." : ""));
            return;
          }
          if (candidate.sentAudio) {
            liveReady = false;
            liveWrite.restart();
            setPhase("reconnecting");
            e.message("Connection interrupted. Wait for listening to resume." +
              (liveWrite.hasDraft() ? " Your last words are still in the preview." : ""));
            // One fresh connection, still subject to the original capture deadline.
            reconnectTimer = window.setTimeout(() => {
              if (!closed && liveValid() && !document.hidden) void connectLive(true);
            }, 750);
            return;
          }
          live = undefined;
          liveReady = false;
          if (liveConnection.current === candidate) liveConnection.current = undefined;
          liveWrite.clear();
          e.message("Live voice typing is unavailable. Using the original voice transcription.");
        },
        expiring() {
          if (closed) return;
          dispose();
          setPhase("paused");
          e.message("Voice session ended. Tap the mic to resume.");
        },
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
        if (recovery) {
          setPhase("listening");
          e.message("Reconnected. Repeat only words missing from the preview.");
        }
      } catch {
        candidate.stop();
        if (closed || session.signal.aborted) return;
        if (recovery) {
          fail("Could not reconnect. Tap the mic to resume." +
            (liveWrite.hasDraft() ? " Unconfirmed words were not saved." : ""));
          return;
        }
        // No PCM has been streamed yet, so the old phrase route is safe.
        live = undefined;
        if (liveConnection.current === candidate) liveConnection.current = undefined;
        e.message("Live voice typing is unavailable. Using the original voice transcription.");
      }
    }
    async function start() {
      if (closed || document.hidden) return;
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
            noiseSuppression: true,
            echoCancellation: true,
            autoGainControl: true,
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
        // Guests and accounts outside the rollout use the existing batch
        // microphone flow without a token request or an unavailable warning.
        if (liveEnabled) {
          await connectLive(false);
        }
        if (closed) return;
        const source = context.createMediaStreamSource(stream);
        node = new AudioWorkletNode(context, "voice-input");
        node.port.onmessage = (ev) => {
          if (!closed && !document.hidden) {
            if (!live) detector.push(ev.data);
            else if (liveReady) live.push(ev.data); // Drop frames during reconnect.
          }
        };
        source.connect(node);
        node.connect(context.destination);
        stream.getAudioTracks()[0].onended = () => {
          if (!closed) fail("Microphone disconnected.");
        };
        setPhase("listening");
        timer = window.setTimeout(() => {
          dispose();
          setPhase("paused");
          e.message(
            "Voice paused after two minutes. Tap the mic to resume.",
          );
        }, 120000);
      } catch (err) {
        if (!closed)
          fail(
            err instanceof DOMException && err.name === "NotAllowedError"
              ? "Microphone blocked. Allow microphone access and tap the mic again."
              : "Could not start the microphone. Check your browser permissions.",
          );
      }
    }
    let timer = window.setTimeout(start, e.state.editArea ? 0 : 120);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", cancel, true);
      if (stopLive.current === stopFromControl) stopLive.current = undefined;
      // A click-away, unmount, or destination change is not a request to
      // save speculative Live words. Intentional stops have already drained.
      if (!closed) dispose(!!live);
    };
    // Track the destination by ID, not by object identity on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e, id, mode, scope, liveEnabled, attempt]);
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
              : "Voice typing on · Select text, a note, or a photo";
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
        aria-pressed={mode !== "off"}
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
            if (!target)
              e.message(
                "Select a photo, note or text, or drag an empty area to dictate.",
              );
          } else if (phase === "paused") retry(n => n + 1);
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
            Listen automatically when you select a photo, note, text or empty
            area. {liveEnabled
              ? "Audio goes to Gemini as you speak, or as clips if live voice is unavailable. Free-tier audio may be reviewed by Google; avoid sensitive information."
              : "Audio goes to Gemini as clips."}
          </p>
          <div>
            <button onClick={() => choose("off")}>Turn off</button>
            <button
              className={s.blue}
              onClick={() => {
                choose("on");
                if (!target)
                  e.message(
                    "Select a photo, note, text or empty area to start.",
                  );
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
