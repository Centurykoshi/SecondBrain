import { changeMic, defaultsMic, useMicrophone } from "../features/microphone";
import { restoreVoiceDraft } from "../features/liveDraft";
import { FontPicker } from "./FontPicker";
import {Appearance, ColorField} from "./Appearance";
import {isDark} from "../editor/appearance";
import { useState, useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { stabilizationLabel, stabilizationLevel } from "../editor/stabilizer";
import { motion } from "motion/react";
import {
  Mic,
  Palette,
  MousePointer2,
  Settings,
  X,
  PanelsLeftBottom,
  Keyboard,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash2,
  Copy,
  FilePenLine,
  Download,
  Image as ImageIcon,
  Check,
  RectangleHorizontal,
  SquareRoundCorner,
  Circle,
  Triangle,
  Hexagon,
  Diamond,
  Star,
  Frame,
  Scan,
  Minus,
  PenTool,
  Paintbrush,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  Underline,
} from "lucide-react";
import {
  colors,
  isText,
  type Shape,
  type Tool,
  type Style,
} from "../editor/model";
import { clamp, screen } from "../editor/geometry";
import { font, layout } from "../editor/render";
import { formats } from "../features/export";
import type { Editor } from "../editor/Editor";
import s from "./Board.module.css";
import { ShortcutDialog } from "./ShortcutDialog";
import { ArtistSearch } from "./ArtistSearch";
import { defaultNoteTape } from "../editor/model";
import { PhotoFields, PhotographInspector, PhotoSwitch, TapeControl } from "./PhotoInspector";
import { PortalPanel } from "./PortalPanel";
import { StoryboardPanel } from "./Storyboard";
type Props = { e: Editor };
// A selected linked paper uses contextual Enter to navigate unless the user
// explicitly assigned or cleared that action. The real Edit button remains.
function EditTextAction({ e }: Props) {
  if (!e.canEditSelectedText) return null;
  const key = e.shortcut("editText");
  const contextualPortalEnter =
    key === "Enter" && e.selected.length === 1 && !!e.selected[0].portal &&
    e.shortcuts.followPortal === undefined &&
    !Object.values(e.shortcuts).includes("Enter");
  const hint = contextualPortalEnter ? "" : key;
  return (
    <button
      aria-label="Edit selected text"
      className={s.editTextAction}
      title={hint ? "Edit selected text (" + hint + ")" : "Edit selected text"}
      onClick={() => e.editSelectedText()}
    >
      <FilePenLine aria-hidden="true" />
      <span>Edit text</span>{hint && <small>{hint}</small>}
    </button>
  );
}
function Toggle({
  label,
  value,
  on,
}: {
  label: string;
  value: boolean;
  on: (v: boolean) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="checkbox"
        checked={value}
        onChange={(ev) => on(ev.target.checked)}
      />
    </label>
  );
}
function Range({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  on,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  on: (v: number) => void;
}) {
  return (
    <label title={label + " · " + Math.round(value * 100) / 100}>
      {label}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(ev) => on(ev.target.valueAsNumber)}
      />
    </label>
  );
}
function StabilizationControl({
  e,
  compact = false,
}: Props & { compact?: boolean }) {
  const value = stabilizationLevel(e.prefs.stabilization),
    status = stabilizationLabel(value);
  const control = (
    <input
      aria-label={compact ? "Stroke stabilization" : "Stabilization"}
      aria-valuetext={status}
      title="Adjust stabilization for new freehand strokes"
      type="range"
      min={0}
      max={100}
      step={5}
      value={Math.round(value * 100)}
      onChange={(ev) =>
        e.pref({ stabilization: ev.target.valueAsNumber / 100 })
      }
      className={compact ? s.opacity : undefined}
      style={
        compact ? ({ "--v": value * 100 + "%" } as CSSProperties) : undefined
      }
    />
  );
  return compact ? (
    <>
      <div className={s.styleLabel}>Stabilization · {status}</div>
      {control}
    </>
  ) : (
    <label>
      <span>Stabilization · {status}</span>
      {control}
    </label>
  );
}
function Choice<T extends string>({
  label,
  value,
  options,
  on,
}: {
  label: string;
  value: T;
  options: readonly T[];
  on: (v: T) => void;
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(ev) => on(ev.target.value as T)}
      >
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}
function Color({
  label,
  value,
  on,
}: {
  label: string;
  value: string;
  on: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="color"
        value={value}
        onChange={(ev) => on(ev.target.value)}
      />
    </label>
  );
}
export function hasStyleContext(e: Editor) {
  return e.ids.size > 0 || !["select", "hand", "story"].includes(e.state.tool);
}
function Styles({ e }: Props) {
  const st = e.style,
    tool = e.state.tool,
    item = e.selected[0];
  const text = item ? isText(item) : ["text", "note"].includes(tool);
  const strokeOnly = ["draw", "pencil", "highlighter", "line", "arrow"];
  const fill = item
    ? e.selected.some((shape) => !strokeOnly.includes(shape.kind))
    : !strokeOnly.includes(tool);
  const title = text
    ? item?.kind === "note" || tool === "note"
      ? "Note"
      : "Text"
    : !hasStyleContext(e)
      ? "Default styles"
      : item
        ? "Object style"
        : fill
          ? "Shape style"
          : "Stroke style";
  const noteTape = item
    ? item.noteTape ?? { ...defaultNoteTape, enabled: false }
    : e.prefs.noteTape ?? defaultNoteTape;
  const update = (v: Partial<Style>) => e.styleChange(v);
  return (
    <aside
      aria-label="Styles panel"
      className={
        s.panel +
        " " +
        s.contextPanel +
        (item?.photo ? " " + s.photoPanel : "") +
        " " +
        (e.state.showStyles ? s.open + " " + s.manualPanel : "")
      }
    >
      {item?.photo ? (
        <PhotographInspector e={e} item={item} key={item.id} />
      ) : tool === "eraser" ? (
        <>
          <h3>Eraser</h3>
          {["Object", "Partial"].map((label, i) => (
            <button
              key={label}
              aria-pressed={e.prefs.partial === !!i}
              onClick={() => e.pref({ partial: !!i })}
            >
              {label}
            </button>
          ))}
        </>
      ) : (
        <>
          <h3>{title}</h3>
          <EditTextAction e={e} />
          <div className={s.inkPicker}><span>Color</span><ColorField label="Custom ink" color={st.color} on={color=>update({color})} compact/></div>
          <div className={s.grid} role="group" aria-label="Color palette">
            {colors.map((color, i) => {
              const name = [
                "Black",
                "Gray",
                "Light violet",
                "Violet",
                "Blue",
                "Light blue",
                "Yellow",
                "Orange",
                "Green",
                "Light green",
                "Light red",
                "Red",
              ][i];
              return (
                <button
                  key={color}
                  aria-label={name}
                  title={name}
                  aria-pressed={color === st.color}
                  onClick={() => update({ color })}
                >
                  <span className={s.dot} style={{ background: color }} />
                </button>
              );
            })}
          </div>
          <div className={s.styleLabel}>Opacity</div>
          <input
            aria-label="Opacity"
            title="Opacity"
            type="range"
            className={s.opacity}
            style={{ "--v": st.opacity * 100 + "%" } as CSSProperties}
            value={st.opacity}
            min={0}
            max={1}
            step={0.01}
            onChange={(ev) => update({ opacity: ev.target.valueAsNumber })}
          />
          <div className={s.divider} />
          {text ? (
            <>
              <FontPicker compact
                value={st.font}
                on={(font) => update({ font })}
              />
              <Range
                label="Size"
                min={8}
                max={100}
                step={1}
                value={st.fontSize}
                on={(fontSize) => update({ fontSize })}
              />
              <div className={s.row}>
                {(
                  [
                    ["bold", Bold],
                    ["italic", Italic],
                    ["underline", Underline],
                  ] as const
                ).map(([k, Icon]) => (
                  <button
                    title={k}
                    aria-label={k}
                    key={k}
                    aria-pressed={st[k]}
                    onClick={() => update({ [k]: !st[k] })}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
              <div className={s.row}>
                {(
                  [
                    ["left", AlignLeft],
                    ["center", AlignCenter],
                    ["right", AlignRight],
                  ] as const
                ).map(([align, Icon]) => (
                  <button
                    title={align}
                    aria-label={align}
                    key={align}
                    aria-pressed={st.align === align}
                    onClick={() => update({ align })}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
              {(item?.kind === "note" || tool === "note") && (
                <>
                  <div className={s.notePaper} role="group" aria-label="Paper color">
                    {Object.entries({
                      Lemon: "#fff29c", Mint: "#c5edd9", Sky: "#cadeff", Rose: "#ffd2d9",
                    }).map(([name, paper]) => (
                      <button key={name} aria-label={name + " paper"} title={name}
                        aria-pressed={paper === st.paper} onClick={() => update({ paper })}>
                        <span style={{ background: paper }} />
                      </button>
                    ))}
                    <ColorField label="Paper" color={st.paper} on={(paper) => update({ paper })} compact />
                  </div>
                  {!item?.portal && (
                    <TapeControl
                      {...noteTape}
                      on={(patch) => {
                        if (!item) return e.pref({ noteTape: { ...noteTape, ...patch } });
                        e.replace(e.movable
                          .filter((row) => row.kind === "note" && !row.portal)
                          .map((row) => ({
                            ...row,
                            noteTape: { ...(row.noteTape ?? { ...defaultNoteTape, enabled: false }), ...patch },
                          })), "noteTape" + Object.keys(patch)[0] + [...e.ids].join());
                      }}
                    />
                  )}
                  <PhotoSwitch
                    label="Fit text"
                    checked={st.fit}
                    on={(fit) => update({ fit })}
                  />
                  <PhotoSwitch
                    label="Shadow"
                    checked={st.shadow}
                    on={(shadow) => update({ shadow })}
                  />
                </>
              )}
            </>
          ) : (
            <>
              {fill && (
                <>
                  <div className={s.styleLabel}>Fill</div>
                  <div className={s.grid} role="group" aria-label="Fill">
                    {(["None", "White", "Solid", "Pattern"] as const).map(
                      (fill, i) => (
                        <button
                          title={fill + " fill"}
                          aria-label={fill + " fill"}
                          key={fill}
                          aria-pressed={st.fill === fill}
                          onClick={() => update({ fill })}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            fill="none"
                            style={{ strokeWidth: 1.45 }}
                          >
                            <rect x="6" y="3" width="14" height="14" rx="1" />
                            <rect
                              x="3"
                              y="6"
                              width="14"
                              height="14"
                              rx="1"
                              fill={
                                ["none", "white", "#aaa", "var(--paper)"][i]
                              }
                            />
                            {i === 3 && (
                              <path d="M3 11l5-5M3 17L14 6M6 20L17 9M12 20l5-5" />
                            )}
                          </svg>
                        </button>
                      ),
                    )}
                  </div>
                </>
              )}
              <div className={s.styleLabel}>Stroke</div>
              <div className={s.grid} role="group" aria-label="Stroke">
                {(["Draw", "Dashed", "Dotted", "Solid"] as const).map(
                  (dash, i) => (
                    <button
                      title={dash + " stroke"}
                      aria-label={dash + " stroke"}
                      key={dash}
                      aria-pressed={st.dash === dash}
                      onClick={() => update({ dash })}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        fill="none"
                      >
                        <circle
                          cx={12}
                          cy={12}
                          r={8}
                          strokeWidth={[3.8, 2.6, 2.6, 2][i]}
                          strokeDasharray={["", "4.25 2.03", ".2 4.37", ""][i]}
                          strokeLinecap={i === 2 ? "round" : "butt"}
                        />
                      </svg>
                    </button>
                  ),
                )}
              </div>
              <div className={s.styleLabel}>Weight</div>
              <div className={s.grid} role="group" aria-label="Stroke weight">
                {[3, 5, 8, 12].map((width, i) => (
                  <button
                    key={width}
                    title={
                      ["Small", "Medium", "Large", "Extra large"][i] + " stroke"
                    }
                    aria-pressed={st.width === width}
                    onClick={() => update({ width })}
                  >
                    {["S", "M", "L", "XL"][i]}
                  </button>
                ))}
              </div>
              {["draw", "pencil", "outline", "highlighter"].includes(tool) && (
                <StabilizationControl e={e} compact />
              )}
            </>
          )}
        </>
      )}
    </aside>
  );
}
// Use the same line breaks and character widths as the painted shape.
function caretAt(e: Editor, shape: Shape) {
  const point = e.editPoint, value = shape.text ?? "";
  if (!point || !value) return value.length;
  const ctx = e.canvas.getContext("2d")!;
  const { n, pad, lines, h } = layout(ctx, shape);
  const top = shape.kind === "note" ? Math.max(pad, (shape.h - h) / 2) : 0;
  const row = Math.max(0, Math.floor((point.y - top) / (n * 1.25)));
  if (row >= lines.length) return value.length;
  let offset = 0;
  for (let i = 0; i <= row; i++) {
    const line = lines[i];
    const start = value.indexOf(line, offset);
    if (start < 0) return value.length;
    if (i !== row) {
      offset = start + line.length;
      if (value[offset] === "\n") offset++;
      continue;
    }
    const width = ctx.measureText(line).width;
    const left = shape.align === "center" ? (shape.w - width) / 2 :
      shape.align === "right" ? shape.w - pad - width : pad;
    const x = point.x - left;
    if (x <= 0) return start;
    if (x >= width) return start + line.length;
    const parts = typeof Intl.Segmenter === "function"
      ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(line), v => v.index)
      : Array.from(line.matchAll(/./gu), v => v.index!);
    parts.push(line.length);
    let lo = 0, hi = parts.length - 1;
    const at = (i: number) => ctx.measureText(line.slice(0, parts[i])).width;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (at(mid) < x) lo = mid;
      else hi = mid;
    }
    return start + parts[x < (at(lo) + at(hi)) / 2 ? lo : hi];
  }
  return value.length;
}

export function TextEdit({ e, shape }: { e: Editor; shape: Shape }) {
  const ref = useRef<HTMLTextAreaElement>(null),
    done = useRef(false),
    restoreFocus = useRef(false);
  const append = !!e.state.editAppend, area = !!e.state.editArea;
  // The marquee itself ends on pointer release. Retain only invisible,
  // non-intercepting native input focus until actual nonempty text arrives.
  const [pending, setPending] = useState(area && !shape.text?.trim());
  useLayoutEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    const caret = append ? input.value.length : caretAt(e, shape);
    input.setSelectionRange(caret, caret);
    input.scrollTop = 0;
    // System dictation overlays may temporarily move focus out of the browser.
    // Keep the active draft and caret instead of committing it on window blur.
    const focus = () => {
      if (!restoreFocus.current || done.current) return;
      restoreFocus.current = false;
      if (document.activeElement === document.body || document.activeElement === input)
        input.focus({ preventScroll: true });
    };
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [append, e, shape]);
  const z = e.cam.zoom,
    p = screen(e.cam, shape),
    { pad, n, h } = layout(e.canvas.getContext("2d")!, shape);
  // Layout before applying camera zoom. Keep native controls above small
  // font limits and scale the whole editor around the shape's center.
  const units = Math.max(1, 16 / n), scale = z / units;
  const width = shape.w * units, height = shape.h * units;
  function end(cancel = false) {
    if (!done.current && ref.current && e.state.edit?.id === shape.id) {
      done.current = true;
      e.finishText(shape, ref.current.value, cancel);
    }
  }
  return (
    <textarea
      ref={ref}
      className={s.editor + (area ? " " + s.areaEditor + (pending ? " " + s.areaPending : "") : "")}
      aria-label={area ? "Type in selected area" : "Edit text"}
      data-voice-editor=""
      data-layout-units={units}
      data-area-input={area ? "true" : undefined}
      data-area-pending={area && pending ? "true" : undefined}
      maxLength={200000}
      defaultValue={shape.text}
      onBlur={(ev) => {
        if (ev.relatedTarget) {
          end();
          return;
        }
        // A null relatedTarget can mean an OS window lost focus rather than
        // that the user clicked another canvas/control in this document.
        queueMicrotask(() => {
          if (done.current || !ref.current) return;
          if (!document.hasFocus()) restoreFocus.current = true;
          else if (document.activeElement !== ref.current) end();
        });
      }}
      onBeforeInput={(ev) => restoreVoiceDraft(ev.currentTarget)}
      onPaste={(ev) => restoreVoiceDraft(ev.currentTarget)}
      onCut={(ev) => restoreVoiceDraft(ev.currentTarget)}
      onCompositionStart={(ev) => {
        restoreVoiceDraft(ev.currentTarget);
        if (area) ev.currentTarget.dataset.areaComposing = "true";
      }}
      onCompositionEnd={(ev) => {
        if (area) delete ev.currentTarget.dataset.areaComposing;
      }}
      onInput={(ev) => {
        if (shape.kind === "text") {
          const a = ev.currentTarget;
          if (area) setPending(!a.value.trim());
          a.style.height = "auto";
          a.style.height = Math.max(e.textEditMinimum * units, a.scrollHeight) + "px";
        }
      }}
      onKeyDown={(ev) => {
        const hadDraft = !ev.nativeEvent.isComposing && restoreVoiceDraft(ev.currentTarget);
        // The invisible empty marquee normally allows first-key canvas
        // shortcuts. Once real interim words are visible, however, a manual
        // typing gesture belongs to this editor, not a canvas tool change.
        if (hadDraft && !ev.ctrlKey && !ev.metaKey && !ev.altKey &&
            (ev.key.length === 1 || ["Backspace", "Delete", "Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(ev.key)))
          ev.stopPropagation();
        if (ev.nativeEvent.isComposing || ev.keyCode === 229 || ev.currentTarget.dataset.areaComposing === "true") return;
        if (
          ev.key === "Escape" ||
          (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey))
        ) {
          ev.preventDefault();
          ev.stopPropagation();
          end(ev.key === "Escape");
          if (area) e.top.focus({ preventScroll: true });
        }
      }}
      style={{
        left: p.x + width * (scale - 1) / 2,
        top: p.y + height * (scale - 1) / 2,
        width, height,
        padding: pad * units,
        paddingTop:
          shape.kind === "note" ? Math.max(pad, (shape.h - h) / 2) * units : 0,
        font: font(shape, n * units),
        lineHeight: "1.25",
        textAlign: shape.align,
        color:
          isDark(e.bg) &&
          shape.kind === "text" &&
          shape.color === colors[0]
            ? "#f4f5fa"
            : shape.color,
        textDecoration: shape.underline ? "underline" : "none",
        transformOrigin: `${width / 2}px ${height / 2}px`,
        transform: `rotate(${shape.rotation}rad) scale(${scale})`,
        background: shape.kind === "note" ? shape.paper : shape.caption ? "#131820ba" : "transparent",
        overflowY: shape.kind === "note" ? "auto" : "hidden",
      }}
    />
  );
}
const sections = [
  ["Appearance", Palette],
  ["Canvas", MousePointer2],
  ["Drawing", PenTool],
  ["Images", ImageIcon],
  ["Workspace", PanelsLeftBottom],
  ["Microphone", Mic],
] as const;
function SettingsPanel({ e }: Props) {
  const p = e.prefs;
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<string>("Appearance");
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => {
      node.close();
      void e.flush();
    };
  }, [e]);

  return (
    <dialog
      data-popup=""
      ref={dialog}
      aria-label="Settings"
      className={s.preferences}
      onCancel={(ev) => {
        ev.preventDefault();
        e.menu("");
      }}
    >
      <header>
        <div>
          <Settings />
          Settings
        </div>
        <button onClick={() => e.menu("")} aria-label="Close settings">
          <X />
        </button>
      </header>
      <div className={s.prefLayout}>
        <nav aria-label="Settings sections">
          {sections.map(([title, Icon]) => (
            <button
              key={title}
              aria-pressed={title === tab}
              onClick={(event) => {
                event.currentTarget.closest("nav")?.parentElement?.scrollTo(0, 0);
                setTab(title);
              }}
            >
              <Icon />
              {title}
            </button>
          ))}
        </nav>
        <section key={tab}>
          <h2>{tab}</h2>
          {tab === "Appearance" && <Appearance e={e}/>}
          {tab === "Canvas" && (
            <>
              <p>Adjust navigation, alignment and motion.</p>
              <h3>Navigation</h3>
              <Range
                label="Zoom sensitivity"
                min={0.2}
                max={3}
                value={p.zoomSpeed}
                on={(zoomSpeed) => e.pref({ zoomSpeed })}
              />
              <Toggle
                label="Trackpad scroll to pan"
                value={p.trackpad}
                on={(trackpad) => e.pref({ trackpad })}
              />
              <Toggle
                label="Snap to objects"
                value={p.snap}
                on={(snap) => e.pref({ snap })}
              />
              <h3>Motion</h3>
              <Toggle
                label="Reduce motion"
                value={p.reduced}
                on={(reduced) => e.pref({ reduced })}
              />
              <Range
                label="Animation intensity"
                max={1.5}
                value={p.intensity}
                on={(intensity) => e.pref({ intensity })}
              />
            </>
          )}
          {tab === "Drawing" && (
            <>
              <p>Set the feel of your pen strokes.</p>
              <StabilizationControl e={e} />
              <p>
                Steadies new freehand strokes. Higher values smooth slow
                movement with a little trailing response; Off leaves your input
                unchanged.
              </p>
              <Range
                label="Smoothing"
                value={p.style.smooth}
                on={(smooth) => e.pref({ style: { ...p.style, smooth } })}
              />
              <Toggle
                label="Pressure"
                value={p.style.pressure}
                on={(pressure) => e.pref({ style: { ...p.style, pressure } })}
              />
            </>
          )}
          {tab === "Images" && <Images e={e} />}
          {tab === "Microphone" && <MicrophoneSettings />}
          {tab === "Workspace" && (
            <>
              <p>
                {e.cloud
                  ? "Boards sync to your account. Settings stay in this browser."
                  : "Your guest papers are stored in this browser. Clearing site data removes them."}
              </p>
              <button onClick={() => e.menu("help")}>
                <Keyboard />
                Keyboard shortcuts
              </button>
              <button onClick={() => void e.backup()}>
                <Download />
                Save editable backup
              </button>
            </>
          )}
        </section>
      </div>
    </dialog>
  );
}
function Images({ e }: Props) {
  const p = e.prefs;
  return (
    <>
      <h3>Images · future imports</h3>
      <PhotoFields
        automatic
        p={p.auto ? p.photo : { ...p.photo, clip: "None" }}
        change={(v) => e.pref({
          ...(v.clip !== undefined ? { auto: v.clip !== "None" } : {}),
          photo: { ...p.photo, ...v },
        })}
      />
      <Range
        label="Rotation"
        min={-30}
        max={30}
        step={1}
        value={p.angle}
        on={(angle) => e.pref({ angle })}
      />
      <Toggle
        label="High quality · up to 3200 px"
        value={p.quality}
        on={(quality) => e.pref({ quality })}
      />
      <Toggle
        label="Keep original"
        value={p.original}
        on={(original) => e.pref({ original })}
      />
      <p>
        Standard imports target 200 KB at 1600 px. If detail is lost, enable
        high quality and import again.
      </p>
      <button
        disabled={!e.movable.some((s) => s.photo)}
        onClick={() =>
          e.photoChange({
            clip: "Masking tape",
            place: "Center",
            size: p.photo.size,
          })
        }
      >
        Apply tape to selected photos
      </button>
      <button
        onClick={() =>
          e.replace(
            e.shapes
              .filter((s) => s.photo && !s.locked)
              .map((s) => ({ ...s, photo: { ...s.photo!, clip: "None" } })),
          )
        }
      >
        Remove photo tape on this page
      </button>
    </>
  );
}
function Story({ e }: Props) {
  const o = e.options;
  return (
    <>
      <h3>Story Frame</h3>
      {e.story ? (
        <canvas
          aria-label="Story preview"
          className={s.preview}
          ref={(node) => e.attachPreview(node)}
        />
      ) : (
        <p>Drag between two corners on the canvas to frame your Story.</p>
      )}
      <select
        aria-label="Story size"
        value={o.preset}
        onChange={(ev) => {
          const preset = ev.target.value as keyof typeof formats;
          const [width, height] = formats[preset];
          e.setOptions({ preset, width, height });
        }}
      >
        {Object.entries(formats).map(([k, [w, h]]) => (
          <option value={k} key={k}>
            {k === "Custom" ? k : k + " · " + w + " × " + h}
          </option>
        ))}
      </select>
      {o.preset === "Custom" &&
        (["width", "height"] as const).map((k) => (
          <label key={k}>
            {k}
            <input
              type="number"
              min={1}
              max={8192}
              value={o[k]}
              onChange={(ev) =>
                e.setOptions({
                  [k]: clamp(Math.round(+ev.target.value), 1, 8192),
                })
              }
            />
          </label>
        ))}
      <div className={s.row}>
        <button
          disabled={!e.story}
          className={s.blue}
          onClick={() => e.exportImage("download", true)}
        >
          Export {o.format}
        </button>
        <button disabled={!e.story} onClick={() => e.exportImage("copy", true)}>
          Copy
        </button>
        <button title="Close Story" onClick={() => e.tool("select")}>
          <Check />
        </button>
      </div>
      <button disabled={!e.story} onClick={() => e.centerStory()}>
        Center frame on content
      </button>
      <button disabled={!e.story} onClick={() => e.addStoryFrame()}>
        Add to storyboard
      </button>
      <button
        title={e.hint("storyboard", "Storyboard Walk")}
        onClick={() => e.menu("storyboard")}
      >
        Storyboard Walk
        {e.storyFrames.length ? " · " + e.storyFrames.length : ""}
      </button>
      <Choice
        label="File"
        options={["PNG", "JPEG", "WebP"]}
        value={o.format}
        on={(format) => e.setOptions({ format })}
      />
      <Color
        label="Background"
        value={o.background}
        on={(background) => e.setOptions({ background })}
      />
      <Choice
        label="Texture"
        options={["Plain", "Dots", "Squares", "Notebook"]}
        value={o.texture}
        on={(texture) => e.setOptions({ texture })}
      />
      {(["transparent", "clips", "shadows"] as const).map((k) => (
        <Toggle
          key={k}
          label={k === "clips" ? "Tape" : k[0].toUpperCase() + k.slice(1)}
          value={o[k]}
          on={(v) => e.setOptions({ [k]: v })}
        />
      ))}
      {(["margin", "padding", "radius"] as const).map((k) => (
        <Range
          key={k}
          label={k[0].toUpperCase() + k.slice(1)}
          max={300}
          step={1}
          value={o[k]}
          on={(v) => e.setOptions({ [k]: v })}
        />
      ))}
    </>
  );
}
function Pages({ e }: Props) {
  const pages = e.board.pages;
  return (
    <>
      <h3>Pages</h3>
      {pages
        .filter((p) => !p.deleted)
        .map((p) => (
          <button
            key={p.id}
            aria-pressed={p.id === e.pid}
            onClick={() => e.pageAction("open", p.id)}
          >
            {p.id === e.pid && <Check />}
            {p.name}
          </button>
        ))}
      <div className={s.row}>
        {(
          [
            ["rename", FilePenLine],
            ["copy", Copy],
            ["up", ArrowUp],
            ["down", ArrowDown],
            ["trash", Trash2],
          ] as const
        ).map(([key, Icon]) => (
          <button
            key={key}
            title={key + " page"}
            aria-label={key + " page"}
            onClick={() =>
              e.pageAction(
                key,
                e.pid,
                key === "rename" ? prompt("Page name", e.page.name) || "" : "",
              )
            }
          >
            <Icon />
          </button>
        ))}
      </div>
      <button onClick={() => e.pageAction("new")}>
        <Plus />
        New page
      </button>
      {pages
        .filter((p) => p.deleted)
        .map((p) => (
          <button key={p.id} onClick={() => e.pageAction("recover", p.id)}>
            Restore {p.name}
          </button>
        ))}
    </>
  );
}
const more = [
  ["pencil", Paintbrush],
  ["line", Minus],
  ["rectangle", RectangleHorizontal],
  ["rounded", SquareRoundCorner],
  ["ellipse", Circle],
  ["circle", Circle],
  ["triangle", Triangle],
  ["polygon", Hexagon],
  ["star", Star],
  ["diamond", Diamond],
  ["outline", PenTool],
  ["frame", Frame],
  ["story", Scan],
] as const;
function Actions({ e }: Props) {
  const selected = e.selected;
  const movable = e.movable.length;
  const groups = [
    {
      title: "Selection",
      actions: ["Duplicate", "Delete", "Group", "Ungroup", "Lock", "Unlock"],
    },
    { title: "Arrange", actions: ["Front", "Back", "Flip X", "Flip Y"] },
    {
      title: "Align",
      actions: [
        "Left",
        "Center X",
        "Right",
        "Top",
        "Center Y",
        "Bottom",
        "Distribute X",
        "Distribute Y",
      ],
    },
  ];
  return (
    <>
      <div className={s.portalActionsHeader}>
        <h3>Actions</h3>
        <button
          title={e.hint("paperPortal", "Link a paper")}
          onClick={() => e.menu("paperPortal")}
        >
          Link a paper
        </button>
      </div>
      {e.storyFrames.length > 0 && (
        <button
          title={e.hint("storyboard", "Storyboard Walk")}
          onClick={() => e.menu("storyboard")}
        >
          Storyboard Walk
        </button>
      )}
      {selected.length === 1 && selected[0].portal && (
        <button
          title={e.hint("followPortal", "Open linked paper")}
          onClick={() => void e.followPortal(selected[0].portal!)}
        >
          Open linked paper
        </button>
      )}
      <div className={s.actionGrid}>
        <button
          title={e.hint("undo", "Undo")}
          aria-label="Undo change"
          disabled={!e.past.length && !e.busy}
          onClick={() => e.undo()}
        >
          Undo
        </button>
        <button
          title={e.hint("redo", "Redo")}
          aria-label="Redo change"
          disabled={!e.future.length}
          onClick={() => e.undo(true)}
        >
          Redo
        </button>
      </div>
      <button
        disabled={!e.shapes.length}
        onClick={() => {
          e.select(e.shapes.map((shape) => shape.id));
          e.menu("");
        }}
      >
        Select all<small>{e.shortcut("selectAll")}</small>
      </button>
      <EditTextAction e={e} />
      {!selected.length ? (
        <p className={s.actionHint}>Select an object to arrange or edit it.</p>
      ) : (
        groups
          .filter((group) => group.title !== "Align" || movable > 1)
          .map((group) => (
            <div
              key={group.title}
              className={s.actionGroup}
              role="group"
              aria-label={group.title}
            >
              <div className={s.styleLabel}>{group.title}</div>
              <div className={s.actionGrid}>
                {group.actions.map((label) => (
                  <button
                    key={label}
                    disabled={
                      label === "Unlock"
                        ? !selected.some((shape) => shape.locked)
                        : label === "Duplicate"
                          ? false
                          : !movable ||
                            (label === "Group" && movable < 2) ||
                            (label === "Ungroup" &&
                              !selected.some((shape) => shape.group)) ||
                            (label.startsWith("Distribute") && movable < 3)
                    }
                    onClick={() => e.action(label)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ))
      )}
    </>
  );
}
export function Panels({ e }: Props) {
  const { popup: k, tool, showStyles } = e.state;
  const anim = { duration: e.reduce ? 0 : 0.13 * e.prefs.intensity };
  const position: CSSProperties =
    k === "more"
      ? { bottom: 68, left: "max(8px, min(calc(50% - 30px), 100% - 268px))" }
      : k === "share"
        ? { top: 49, right: 8 }
        : k === "zoom"
          ? { bottom: "var(--zoom-bottom)", left: 8 }
          : { top: 48, left: k === "pages" ? "min(100px, 100% - 268px)" : 8 };
  return (
    <>
      {k === "paperTrail" ? (
        <ArtistSearch e={e} key={e.board.id} />
      ) : k === "storyboard" ? null : tool === "story" ? (
        <motion.div
          className={s.popover + " " + s.story}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={anim}
        >
          <Story e={e} />
        </motion.div>
      ) : (
        !k && (showStyles || hasStyleContext(e)) && <Styles e={e} />
      )}
      {k === "help" && <ShortcutDialog e={e} />}
      {k === "settings" && <SettingsPanel e={e} />}
      {k &&
        k !== "settings" &&
        k !== "account" &&
        k !== "help" &&
        k !== "savedViews" &&
        k !== "searchAll" &&
        k !== "paperTrail" &&
        !showStyles && (
          <motion.section
            data-popup=""
            className={s.popover + " " + (k === "images" ? s.wide : "")}
            style={position}
            key={k}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={anim}
          >
            {k === "pages" && <Pages e={e} />}
            {k === "storyboard" && <StoryboardPanel e={e} />}
            {k === "paperPortal" && (
              <PortalPanel e={e} key={e.board.id + e.pid} />
            )}

            {k === "images" && <Images e={e} />}
            {k === "actions" && <Actions e={e} />}
            {k === "more" && (
              <div className={s.more}>
                {more.map(([key, Icon]) => (
                  <button
                    aria-pressed={tool === key}
                    title={e.hint(
                      key,
                      key === "story"
                        ? "Story Frame"
                        : key[0].toUpperCase() + key.slice(1),
                    )}
                    key={key}
                    onClick={() => e.tool(key as Tool)}
                  >
                    <Icon />
                    {key === "story"
                      ? "Story Frame"
                      : key[0].toUpperCase() + key.slice(1)}
                  </button>
                ))}
              </div>
            )}
            {k === "share" && (
              <>
                <h3>Share from this device</h3>
                <p>
                  {e.cloud
                    ? "Signed in · " + e.state.sync
                    : "Guest boards are stored only in this browser."}
                </p>
                <button onClick={() => e.exportImage("copy")}>
                  <Copy />
                  Copy {e.ids.size ? "selection" : "board"} as image
                </button>
                <button onClick={() => e.exportImage("download")}>
                  <Download />
                  Export PNG
                </button>
                <button onClick={() => e.tool("story")}>
                  <Scan />
                  Story Frame
                </button>
                <button onClick={() => e.backup()}>
                  <Download />
                  Save whiteboard
                </button>
                <button onClick={() => { e.menu(""); e.pickBackup(); }}>
                  <FilePenLine /> Import whiteboard
                </button>
                {e.canLinkFile && (
                  <button onClick={() => void e.toggleFileSave()}>
                    <Download /> {e.linkedFile ? "Stop file autosave" : "Autosave to file…"}
                  </button>
                )}
                <p>{e.linkedFile ? "Autosaving to " + e.linkedFile.handle.name + " while open."
                  : "Editable .paperboard files keep strokes, images and pages. Import opens a copy."}</p>
              </>
            )}
            {k === "zoom" && (
              <>
                <button
                  title={e.hint("savedViews", "Saved views")}
                  onClick={() => e.menu("savedViews")}
                >
                  Saved views
                  {e.shortcut("savedViews") && (
                    <small>{e.shortcut("savedViews")}</small>
                  )}
                </button>
                <button onClick={() => e.zoom(1.25)}>
                  Zoom in<small>{e.shortcut("zoomIn")}</small>
                </button>
                <button onClick={() => e.zoom(0.8)}>
                  Zoom out<small>{e.shortcut("zoomOut")}</small>
                </button>
                <button
                  onClick={() => {
                    e.fit();
                    e.menu("");
                  }}
                >
                  Fit to content<small>{e.shortcut("fit")}</small>
                </button>
                <button
                  disabled={!e.ids.size}
                  onClick={() => {
                    e.fit(true);
                    e.menu("");
                  }}
                >
                  Zoom to selection<small>{e.shortcut("fitSelection")}</small>
                </button>
                <button
                  onClick={() => {
                    e.fit(false, true);
                    e.menu("");
                  }}
                >
                  Reset to 100%<small>{e.shortcut("resetZoom")}</small>
                </button>
              </>
            )}
          </motion.section>
        )}
    </>
  );
}

function MicrophoneSettings() {
  const p = useMicrophone();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let open = true;
    const media = navigator.mediaDevices;
    const refresh = async () => {
      try {
        const list = await media.enumerateDevices();
        if (open) setDevices(list.filter(d => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default"));
      } catch { /* System default remains available. */ }
    };
    void refresh();
    media?.addEventListener?.("devicechange", refresh);
    return () => { open = false; media?.removeEventListener?.("devicechange", refresh); };
  }, []);
  const toggle = (k: Exclude<keyof typeof defaultsMic, "seconds" | "device">, label: string) =>
    <Toggle label={label} value={p[k]} on={value => changeMic({ [k]: value })} />;
  return <>
    <p>These settings apply to this browser. Opening settings stops recording. Gemini receives audio only during dictation.</p>
    <Toggle label="Enable voice typing" value={p.mode === "on"} on={on => changeMic({ mode: on ? "on" : "off" })} />
    <h3>Start automatically</h3>
    <p>Leave all five off for manual dictation. Select an item and tap the mic to start.</p>
    {toggle("area", "Draw a new text area")}
    {toggle("text", "Enter a text box to type")}
    {toggle("note", "Enter a sticky note to type")}
    {toggle("select", "Single-click existing text or notes")}
    {toggle("photo", "Select a photo for a caption")}
    <label>Pause after silence
      <select value={p.seconds} onChange={ev => changeMic({ seconds: Number(ev.target.value) })}>
        {[10,15,30,60,120,300].map(n => <option key={n} value={n}>{n < 60 ? n+" seconds" : n === 60 ? "1 minute" : n/60+" minutes"}</option>)}
      </select>
    </label>
    <h3>Transcription</h3>
    {toggle("live", "Show live words when available")}
    <p>Turn this off to transcribe in clips after a pause. Live access depends on your account. Both modes use Gemini.</p>
    {toggle("animate", "Reveal words as you speak")}
    {toggle("polish", "Extra formatting pass for live text")}
    <p>Formatting sends only the dictated text to Gemini and can use extra quota.</p>
    {toggle("keep", "Keep unconfirmed words on Stop")}
    {toggle("reconnect", "Retry interrupted live connections")}
    <h3>Audio input</h3>
    <label>Microphone
      <select value={p.device} onChange={ev => changeMic({ device: ev.target.value })}>
        <option value="">System default</option>
        {p.device && !devices.some(d => d.deviceId === p.device) && <option value={p.device}>Unavailable device</option>}
        {devices.map((d,i) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Input "+(i+1)}</option>)}
      </select>
    </label>
    <p>Device names may appear only after you grant microphone access. Audio processing depends on your browser.</p>
    {toggle("noise", "Suppress background noise")}
    {toggle("echo", "Cancel echo")}
    {toggle("gain", "Automatically adjust input level")}
    <button onClick={() => changeMic(defaultsMic)}>Reset microphone preferences</button>
  </>;
}
