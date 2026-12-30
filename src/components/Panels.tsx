import { useEffect, useRef, type CSSProperties } from "react";
import { motion } from "motion/react";
import {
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
  FlipHorizontal,
  FlipVertical,
  RotateCcw,
} from "lucide-react";
import {
  colors,
  clips,
  isText,
  natural,
  papers,
  type Shape,
  type Photo,
  type Tool,
  type Style,
} from "../editor/model";
import { clamp, screen } from "../editor/geometry";
import { font, layout } from "../editor/render";
import { formats } from "../features/export";
import type { Editor } from "../editor/Editor";
import s from "./Board.module.css";
type Props = { e: Editor };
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
function PhotoFields({
  p,
  change,
}: {
  p: Photo;
  change: (p: Partial<Photo>) => void;
}) {
  return (
    <>
      <Choice
        label="Clip"
        value={p.clip}
        options={clips}
        on={(clip) => change({ clip })}
      />
      {p.clip !== "None" && (
        <>
          <Choice
            label="Place"
            value={p.place}
            options={["Left", "Center", "Right"] as const}
            on={(place) => change({ place })}
          />
          <Range
            label="Clip size"
            min={0.4}
            max={2}
            value={p.size}
            on={(size) => change({ size })}
          />
        </>
      )}
      <Range
        label="Border"
        value={p.border}
        max={0.15}
        step={0.002}
        on={(border) => change({ border })}
      />
      <Toggle
        label="Shadow"
        value={p.shadow}
        on={(shadow) => change({ shadow })}
      />
      <Toggle
        label="Lift corners"
        value={p.lift}
        on={(lift) => change({ lift })}
      />
      <Toggle
        label="Animate"
        value={p.animate}
        on={(animate) => change({ animate })}
      />
    </>
  );
}
function Adjust({ e, item }: { e: Editor; item: Shape }) {
  const p = item.photo!,
    crop = p.crop;
  return (
    <>
      <h3>Photograph</h3>
      <PhotoFields p={p} change={(v) => e.photoChange(v)} />
      <Range
        label="Rotation"
        min={-180}
        max={180}
        step={1}
        value={(item.rotation * 180) / Math.PI}
        on={(v) => e.change({ rotation: (v * Math.PI) / 180 }, "rotate")}
      />
      <Range
        label="Opacity"
        value={item.opacity}
        on={(opacity) => e.change({ opacity }, "alpha")}
      />
      <div className={s.row}>
        <button
          aria-label="Flip horizontal"
          title="Flip horizontal"
          onClick={() => e.action("Flip X")}
        >
          <FlipHorizontal />
        </button>
        <button
          aria-label="Flip vertical"
          title="Flip vertical"
          onClick={() => e.action("Flip Y")}
        >
          <FlipVertical />
        </button>
        <button
          title="Reset photo"
          aria-label="Reset photo"
          onClick={() =>
            e.change({
              photo: natural,
              rotation: 0,
              opacity: 1,
              flipX: false,
              flipY: false,
            })
          }
        >
          <RotateCcw />
        </button>
      </div>
      <div className={s.divider} />
      <Range
        label="Crop"
        min={0.1}
        value={crop.w}
        on={(w) =>
          e.photoChange({ crop: { x: (1 - w) / 2, y: (1 - w) / 2, w, h: w } })
        }
      />
      {crop.w < 1 &&
        (["x", "y"] as const).map((k) => (
          <Range
            key={k}
            label={"Crop " + k.toUpperCase()}
            max={1 - crop.w}
            value={crop[k]}
            on={(v) => e.photoChange({ crop: { ...crop, [k]: v } })}
          />
        ))}
      {(
        ["brightness", "contrast", "saturation", "grayscale", "blur"] as const
      ).map((k) => (
        <Range
          key={k}
          label={k[0].toUpperCase() + k.slice(1)}
          max={k === "blur" ? 18 : k === "grayscale" ? 1 : 2}
          value={p[k]}
          on={(v) => e.photoChange({ [k]: v })}
        />
      ))}
      <button onClick={() => e.exportImage("raw")}>Copy raw photo</button>
    </>
  );
}
function Styles({ e }: Props) {
  const st = e.style,
    tool = e.state.tool,
    item = e.selected[0];
  const text = item ? isText(item) : ["text", "note"].includes(tool);
  const update = (v: Partial<Style>) => e.styleChange(v);
  return (
    <aside
      aria-label="Styles panel"
      className={s.panel + " " + (e.state.showStyles ? s.open : "")}
    >
      {item?.photo ? (
        <Adjust e={e} item={item} />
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
          <div className={s.grid}>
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
              <Choice
                label="Font"
                options={["Arial", "Georgia", "monospace", "cursive"] as const}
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
                  <Color
                    label="Paper"
                    value={st.paper}
                    on={(paper) => update({ paper })}
                  />
                  <Toggle
                    label="Fit text"
                    value={st.fit}
                    on={(fit) => update({ fit })}
                  />
                  <Toggle
                    label="Shadow"
                    value={st.shadow}
                    on={(shadow) => update({ shadow })}
                  />
                </>
              )}
            </>
          ) : (
            <>
              <div className={s.grid}>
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
                          fill={["none", "white", "#aaa", "var(--paper)"][i]}
                        />
                        {i === 3 && (
                          <path d="M3 11l5-5M3 17L14 6M6 20L17 9M12 20l5-5" />
                        )}
                      </svg>
                    </button>
                  ),
                )}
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
                {[3, 5, 8, 12].map((width, i) => (
                  <button
                    key={width}
                    aria-pressed={st.width === width}
                    onClick={() => update({ width })}
                  >
                    {["S", "M", "L", "XL"][i]}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </aside>
  );
}
export function TextEdit({ e, shape }: { e: Editor; shape: Shape }) {
  const ref = useRef<HTMLTextAreaElement>(null),
    done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const z = e.cam.zoom,
    p = screen(e.cam, shape),
    { pad, n, h } = layout(e.canvas.getContext("2d")!, shape);
  function end(cancel = false) {
    if (!done.current) {
      done.current = true;
      e.finishText(shape, ref.current!.value, cancel);
    }
  }
  return (
    <textarea
      ref={ref}
      className={s.editor}
      aria-label="Edit text"
      maxLength={200000}
      defaultValue={shape.text}
      onBlur={() => end()}
      onInput={(ev) => {
        if (shape.kind === "text") {
          const a = ev.currentTarget;
          a.style.height = "auto";
          a.style.height = a.scrollHeight + "px";
        }
      }}
      onKeyDown={(ev) => {
        if (ev.nativeEvent.isComposing) return;
        if (
          ev.key === "Escape" ||
          (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey))
        ) {
          ev.stopPropagation();
          end(ev.key === "Escape");
        }
      }}
      style={{
        left: p.x,
        top: p.y,
        width: shape.w * z,
        height: shape.h * z,
        padding: pad * z,
        paddingTop:
          shape.kind === "note" ? Math.max(pad, (shape.h - h) / 2) * z : 0,
        font: font(shape, n * z),
        lineHeight: "1.25",
        textAlign: shape.align,
        color:
          e.bg === "#202124" &&
          shape.kind === "text" &&
          shape.color === colors[0]
            ? "#f4f5fa"
            : shape.color,
        textDecoration: shape.underline ? "underline" : "none",
        transform: "rotate(" + shape.rotation + "rad)",
        background: shape.kind === "note" ? shape.paper : "transparent",
      }}
    />
  );
}
function SettingsPanel({ e }: Props) {
  const p = e.prefs;
  return (
    <>
      <h3>Workspace</h3>
      <Choice
        label="Theme"
        options={["Light", "Dark", "System"] as const}
        value={p.theme}
        on={(theme) => e.pref({ theme })}
      />
      <Choice
        label="Background"
        value={p.paper}
        options={papers}
        on={(paper) => e.pref({ paper })}
      />
      {p.paper === "Custom" && (
        <Color
          label="Canvas"
          value={p.background}
          on={(background) => e.pref({ background })}
        />
      )}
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
      <Range
        label="Smoothing"
        value={p.style.smooth}
        on={(smooth) => e.styleChange({ smooth })}
      />
      <Toggle
        label="Pressure"
        value={p.style.pressure}
        on={(pressure) => e.styleChange({ pressure })}
      />
      <Range
        label="Animation intensity"
        max={1.5}
        value={p.intensity}
        on={(intensity) => e.pref({ intensity })}
      />
      <Toggle
        label="Reduce motion"
        value={p.reduced}
        on={(reduced) => e.pref({ reduced })}
      />
      <button onClick={() => e.menu("images")}>
        <ImageIcon />
        Images
      </button>
      <p>
        Saved in this browser only. Clearing site data can remove your boards.
        Keep an editable backup.
      </p>
    </>
  );
}
function Images({ e }: Props) {
  const p = e.prefs;
  return (
    <>
      <h3>Images · future imports</h3>
      <Toggle
        label="Automatic clips"
        value={p.auto}
        on={(auto) => e.pref({ auto })}
      />
      <PhotoFields
        p={p.photo}
        change={(v) => e.pref({ photo: { ...p.photo, ...v } })}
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
            clip: p.photo.clip,
            place: p.photo.place,
            size: p.photo.size,
          })
        }
      >
        Apply clip to selection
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
        Remove clips on this page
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
          label={k[0].toUpperCase() + k.slice(1)}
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
const help = [
  ["Select / Hand", "V / H"],
  ["Draw / Pencil", "D / P"],
  ["Highlighter", "Shift D"],
  ["Eraser / Arrow", "E / A"],
  ["Text / Note", "T / N"],
  ["Line / Frame", "L / F"],
  ["Rectangle / Ellipse", "R / O"],
  ["More / Story Frame", "M / S"],
  ["Pan", "Space + drag"],
  ["Fit / Selection", "Shift 1 / 2"],
  ["Zoom / Reset", "+ − / 0"],
  ["Undo / Redo", "⌘ Ctrl Z / Shift Z"],
  ["Copy / Cut / Paste", "⌘ Ctrl C / X / V"],
  ["Duplicate", "⌘ Ctrl D"],
  ["Group / Ungroup", "⌘ Ctrl G / Shift G"],
  ["Import / Backup", "⌘ Ctrl U / S"],
  ["Finish text", "⌘ Ctrl Enter"],
  ["Cancel / Close", "Esc"],
];
export function Panels({ e }: Props) {
  const { popup: k, tool, showStyles } = e.state;
  const anim = { duration: e.reduce ? 0 : 0.13 * e.prefs.intensity };
  const position: CSSProperties =
    k === "more"
      ? { bottom: 68, left: "max(8px, min(calc(50% - 30px), 100% - 268px))" }
      : k === "share"
        ? { top: 49, right: 8 }
        : k === "help"
          ? { bottom: 54, right: 8 }
          : k === "zoom"
            ? { bottom: "var(--zoom-bottom)", left: 8 }
            : { top: 48, left: k === "pages" ? "min(100px, 100% - 268px)" : 8 };
  return (
    <>
      {tool === "story" ? (
        <motion.div
          className={s.popover + " " + s.story}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={anim}
        >
          <Story e={e} />
        </motion.div>
      ) : (
        <Styles e={e} />
      )}
      {k && !showStyles && (
        <motion.section
          data-popup=""
          className={
            s.popover +
            " " +
            (["images", "settings", "help"].includes(k) ? s.wide : "")
          }
          style={position}
          key={k}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={anim}
        >
          {k === "pages" && <Pages e={e} />}
          {k === "settings" && <SettingsPanel e={e} />}
          {k === "images" && <Images e={e} />}
          {k === "actions" && (
            <>
              <div className={s.row}>
                <button
                  title="Undo"
                  aria-label="Undo change"
                  disabled={!e.past.length && !e.busy}
                  onClick={() => e.undo()}
                >
                  Undo
                </button>
                <button
                  title="Redo"
                  aria-label="Redo change"
                  disabled={!e.future.length}
                  onClick={() => e.undo(true)}
                >
                  Redo
                </button>
              </div>
              <button
                onClick={() => {
                  e.select(e.shapes.map((s) => s.id));
                  e.menu("");
                }}
              >
                Select all<small>Ctrl A</small>
              </button>
              {[
                "Duplicate",
                "Delete",
                "Group",
                "Ungroup",
                "Lock",
                "Unlock",
                "Front",
                "Back",
                "Flip X",
                "Flip Y",
                "Left",
                "Center X",
                "Right",
                "Top",
                "Center Y",
                "Bottom",
                "Distribute X",
                "Distribute Y",
              ].map((a) => (
                <button
                  key={a}
                  disabled={!e.ids.size}
                  onClick={() => e.action(a)}
                >
                  {a}
                </button>
              ))}
            </>
          )}
          {k === "more" && (
            <div className={s.more}>
              {more.map(([key, Icon]) => (
                <button
                  aria-pressed={tool === key}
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
                Stored locally in this browser. Clearing site data removes local
                boards.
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
                Editable backup
              </button>
            </>
          )}
          {k === "zoom" && (
            <>
              <button onClick={() => e.zoom(1.25)}>
                Zoom in<small>+</small>
              </button>
              <button onClick={() => e.zoom(0.8)}>
                Zoom out<small>−</small>
              </button>
              <button
                onClick={() => {
                  e.fit();
                  e.menu("");
                }}
              >
                Fit to content<small>Shift 1</small>
              </button>
              <button
                disabled={!e.ids.size}
                onClick={() => {
                  e.fit(true);
                  e.menu("");
                }}
              >
                Zoom to selection<small>Shift 2</small>
              </button>
              <button
                onClick={() => {
                  e.fit(false, true);
                  e.menu("");
                }}
              >
                Reset to 100%<small>0</small>
              </button>
            </>
          )}
          {k === "help" && (
            <>
              <h3>Keyboard shortcuts</h3>
              {help.map(([a, b]) => (
                <div key={a} className={s.row} style={{ padding: 6 }}>
                  {a}
                  <small>{b}</small>
                </div>
              ))}
              <p>
                Use Command on Mac or Ctrl on Windows. Hold Alt while resizing a
                photo to stretch it.
              </p>
            </>
          )}
        </motion.section>
      )}
    </>
  );
}
