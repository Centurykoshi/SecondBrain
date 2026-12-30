import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Film,
  Play,
  Trash2,
  X,
  Download,
} from "lucide-react";
import type { Editor } from "../editor/Editor";
import s from "./Storyboard.module.css";

export function StoryboardPanel({ e }: { e: Editor }) {
  const pages = new Map(e.board.pages.map((p) => [p.id, p]));
  return (
    <section className={s.list} aria-label="Storyboard Walk">
      <header>
        <b>
          <Film /> Storyboard Walk
        </b>
        <button aria-label="Close storyboard" onClick={() => e.menu("")}>
          <X />
        </button>
      </header>
      <p>
        Keep a sequence of Story Frames. Walk through them without moving your
        artwork.
      </p>
      {e.storyFrames.length ? (
        <ol>
          {e.storyFrames.map((f, i) => {
            const page = pages.get(f.page),
              missing = !page || page.deleted;
            return (
              <li key={f.id}>
                <span className={s.index}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className={s.label}>
                  <input
                    aria-label={"Frame " + (i + 1) + " name"}
                    key={f.label}
                    defaultValue={f.label}
                    maxLength={120}
                    onBlur={(ev) => {
                      e.changeStoryFrame(f.id, "rename", ev.target.value);
                      if (!ev.target.value.trim()) ev.target.value = f.label;
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter" && !ev.nativeEvent.isComposing && ev.nativeEvent.keyCode !== 229) {
                        ev.preventDefault();
                        ev.currentTarget.blur();
                      }
                    }}
                  />
                  <small>{missing ? "Page unavailable" : page.name}</small>
                </div>
                <button
                  disabled={missing}
                  aria-label={"View frame " + (i + 1)}
                  onClick={() => e.startWalk(f.id)}
                >
                  <Play />
                </button>
                <div className={s.order}>
                  <button
                    disabled={!i}
                    aria-label={"Move frame " + (i + 1) + " earlier"}
                    onClick={() => e.changeStoryFrame(f.id, "up")}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    disabled={i === e.storyFrames.length - 1}
                    aria-label={"Move frame " + (i + 1) + " later"}
                    onClick={() => e.changeStoryFrame(f.id, "down")}
                  >
                    <ArrowDown />
                  </button>
                </div>
                <button
                  aria-label={"Remove frame " + (i + 1)}
                  title="Remove saved frame (not artwork)"
                  onClick={() => e.changeStoryFrame(f.id, "remove")}
                >
                  <Trash2 />
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p>
          No frames yet. Draw one with the Story Frame tool and add it here.
        </p>
      )}
      <button
        className={s.primary}
        title={e.hint("startWalk", "Start storyboard walk")}
        disabled={!e.walkFrames.length}
        onClick={() => e.startWalk()}
      >
        <Play /> Start walk
      </button>
      <button onClick={() => e.tool("story")}>Back to Story Frame</button>
    </section>
  );
}
export function StoryboardTransport({ e }: { e: Editor }) {
  const walk = e.walking;
  if (!walk) return null;
  return (
    <nav className={s.transport} aria-label="Storyboard playback" data-popup="">
      <button
        aria-label="Previous frame"
        title={e.hint("previousStoryFrame", "Previous frame (Left arrow)")}
        disabled={walk.index === 0}
        onClick={() => e.stepWalk(-1)}
      >
        <ChevronLeft />
      </button>
      <div className={s.now} aria-live="polite">
        <strong>{walk.frame.label}</strong>
        <small>
          {walk.index + 1} / {walk.total} · Storyboard
        </small>
      </div>
      <button
        aria-label="Next frame"
        title={e.hint("nextStoryFrame", "Next frame (Right arrow)")}
        disabled={walk.index + 1 >= walk.total}
        onClick={() => e.stepWalk(1)}
      >
        <ChevronRight />
      </button>
      <button
        aria-label="Export current frame"
        title={e.hint("exportWalk", "Export current frame")}
        onClick={() => void e.exportWalkFrame()}
      >
        <Download />
      </button>
      <button
        aria-label="Exit storyboard walk"
        title={e.hint("stopStoryWalk", "Exit storyboard walk (Esc)")}
        onClick={() => e.stopWalk()}
      >
        <X />
      </button>
    </nav>
  );
}
