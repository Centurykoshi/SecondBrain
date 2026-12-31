import {
  Check,
  Sun,
  Moon,
  Monitor,
  RotateCcw,
  Pencil,
  Minus,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { useLayoutEffect, useState, useRef } from "react";
import { FontPicker } from "./FontPicker";
import { texture } from "../editor/paper";
import type { Editor } from "../editor/Editor";
import { isDark, patternStyle, patterns } from "../editor/appearance";
import s from "./Appearance.module.css";

export function ColorField({
  color,
  label,
  on,
  compact = false,
  hexLabel,
}: {
  color: string;
  label: string;
  on: (value: string) => void;
  compact?: boolean;
  hexLabel?: string;
}) {
  return (
    <div className={s.color}>
      <div className={s.picker} title={label} style={{ background: color }}>
        <Pencil style={{ color: isDark(color) ? "white" : "#242526" }} />
        <input
          type="color"
          aria-label={label}
          value={color}
          onChange={(ev) => on(ev.target.value)}
        />
      </div>
      {!compact && (
        <input
          className={s.hex}
          aria-label={hexLabel || label + " hex"}
          key={color}
          defaultValue={color}
          maxLength={7}
          spellCheck={false}
          onFocus={(ev) => ev.target.select()}
          onKeyDown={(ev) => {
            if (ev.key === "Enter") {
              ev.preventDefault();
              ev.currentTarget.blur();
            }
            if (ev.key === "Escape") {
              ev.preventDefault();
              ev.stopPropagation();
              ev.currentTarget.value = color;
              ev.currentTarget.blur();
            }
          }}
          onBlur={(ev) => {
            let v = ev.target.value.trim().replace(/^#/, "");
            if (v.length === 3)
              v = v
                .split("")
                .map((x) => x + x)
                .join("");
            const next = /^[0-9a-f]{6}$/i.test(v)
              ? "#" + v.toLowerCase()
              : color;
            ev.target.value = next;
            if (next !== color) on(next);
          }}
        />
      )}
    </div>
  );
}
function Sample({ e }: { e: Editor }) {
  const [zoom, setZoom] = useState(1);
  const ref = useRef<HTMLCanvasElement>(null);
  const grid = patternStyle(e.prefs, e.bg);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    function draw() {
      const { clientWidth: w, clientHeight: h } = canvas;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      const c = canvas.getContext("2d")!;
      const x = grid.spacing * 2 - (w * 0.115) / zoom,
        y = (-h * 0.72) / zoom;
      c.setTransform(
        zoom * ratio,
        0,
        0,
        zoom * ratio,
        -x * zoom * ratio,
        -y * zoom * ratio,
      );
      texture(c, { x, y, w: w / zoom, h: h / zoom }, grid.kind, zoom, grid);
    }
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [grid.kind, grid.ink, grid.margin, grid.spacing, grid.size, zoom]);
  return (
    <div className={s.preview} aria-label="Live workspace preview">
      <canvas ref={ref} aria-hidden="true" />
      <div className={s.artwork} style={{ transform: "scale(" + zoom + ")" }}>
        <svg
          className={s.art}
          viewBox="0 0 400 130"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="254" cy="47" r="23" fill="var(--blue)" opacity=".8" />
          <g
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M39 107Q62 97 82 82L125 47L151 68M92 108L141 77 189 22 222 58 238 64 282 105M242 81L281 56 323 89 366 107" />
            <path d="M156 60L176 50 184 57 194 42 218 56M100 67L124 60 132 65 138 59M262 69L276 67 281 72 291 64M53 111Q131 107 168 112T351 110" />
            <path
              strokeWidth="1.4"
              d="M191 28L171 72 185 59 155 95M226 64L242 92M282 63L303 88M123 54L114 72M64 45q6 -1 11 5 1 -5 9 -7M86 32q4 -1 7 3 3 -5 8 -4"
            />
          </g>
        </svg>
        <div
          className={s.sampleText}
          style={(e.prefs.writingFont ?? "Koshi Ink") === "Koshi Ink"
            ? { fontFamily: '"Koshi Ink", Arial, sans-serif', fontSynthesis: "none" }
            : { fontFamily: e.prefs.writingFont }}
        >
          Mountain study
        </div>
      </div>
      <div className={s.miniTools}>
        <button
          aria-label="Zoom preview out"
          disabled={zoom <= 0.5}
          onClick={() => setZoom(zoom / 2)}
        >
          <Minus />
        </button>
        <button aria-label="Reset preview zoom" onClick={() => setZoom(1)}>
          {zoom * 100}%
        </button>
        <button
          aria-label="Zoom preview in"
          disabled={zoom >= 4}
          onClick={() => setZoom(zoom * 2)}
        >
          <Plus />
        </button>
      </div>
    </div>
  );
}
const presets = {
  Warm: "#f8f3e9",
  White: "#ffffff",
  Sage: "#ddece2",
  Mist: "#dce7f6",
  Lilac: "#eae3f5",
  Charcoal: "#202124",
};
function Slider({
  label,
  value,
  min,
  max,
  on,
  unit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  on: (n: number) => void;
  unit: string;
}) {
  return (
    <label className={s.slider}>
      {label}
      <input
        aria-label={label}
        type="range"
        {...{ value, min, max }}
        onChange={(ev) => on(+ev.target.value)}
      />
      <output>
        {value}
        {unit}
      </output>
    </label>
  );
}
export function Appearance({ e }: { e: Editor }) {
  const p = e.prefs,
    grid = patternStyle(p, e.bg);
  const setColor = (background: string) =>
    e.pref({ background, paper: "Custom", pattern: grid.kind });
  return (
    <div className={s.look}>
      <div className={s.left}>
        <Sample e={e} />
        <div className={s.typeBlock}>
          <FontPicker
            value={p.writingFont ?? "Koshi Ink"}
            on={(writingFont) => e.pref({ writingFont })}
          />
          <label className={s.useFont}>
            Use this font in menus too
            <input
              type="checkbox"
              checked={!!p.fontInMenus}
              onChange={(ev) => e.pref({ fontInMenus: ev.target.checked })}
            />
          </label>
        </div>
      </div>
      <div className={s.controls}>
        <div className={s.mode}>
          {(
            [
              ["Light", Sun],
              ["Dark", Moon],
              ["System", Monitor],
            ] as const
          ).map(([theme, Icon]) => (
            <button
              key={theme}
              aria-pressed={p.theme === theme}
              onClick={() => {
                e.pref({ theme });
                void e.flush();
              }}
            >
              <Icon />
              {theme}
            </button>
          ))}
        </div>

        <div className={s.row}>
          <strong>Canvas</strong>
          <div className={s.line}>
            <div className={s.swatches}>
              {Object.entries(presets).map(([name, color]) => (
                <button
                  key={name}
                  title={name}
                  aria-label={name}
                  aria-pressed={e.bg === color}
                  style={{
                    backgroundColor: color,
                    color: isDark(color) ? "white" : "#1a1c23",
                  }}
                  onClick={() =>
                    name === "White" || name === "Charcoal"
                      ? e.pref({ paper: name, pattern: grid.kind })
                      : setColor(color)
                  }
                >
                  {e.bg === color && <Check />}
                </button>
              ))}
            </div>
            <ColorField
              label="Custom"
              hexLabel="Hex color"
              color={e.bg}
              on={setColor}
            />
          </div>
        </div>
        <div className={s.patternRow}>
          <strong>Pattern</strong>
          <div className={s.cards}>
            {patterns.map((kind) => (
              <button
                key={kind}
                aria-pressed={grid.kind === kind}
                onClick={() => e.pref({ pattern: kind })}
              >
                <span aria-hidden="true" data-kind={kind} />
                {kind}
              </button>
            ))}
          </div>
        </div>
        {grid.kind !== "Plain" && (
          <div className={s.pattern}>
            <div className={s.line}>
              <strong>
                {grid.kind === "Dots" ? "Dot color" : "Line color"}
              </strong>
              <button
                className={s.auto}
                aria-pressed={!p.patternColor}
                onClick={() => e.pref({ patternColor: undefined })}
              >
                Auto
              </button>
              <ColorField
                label="Pattern color"
                color={grid.color}
                on={(patternColor) => e.pref({ patternColor })}
              />
            </div>
            <div className={s.sliders}>
              <Slider
                label="Opacity"
                value={grid.opacity}
                unit="%"
                min={4}
                max={100}
                on={(patternOpacity) => e.pref({ patternOpacity })}
              />
              <Slider
                label="Spacing"
                value={grid.spacing}
                unit="px"
                min={12}
                max={54}
                on={(patternSpacing) => e.pref({ patternSpacing })}
              />
              {grid.kind === "Dots" && (
                <Slider
                  label="Size"
                  value={grid.size}
                  unit="px"
                  min={1}
                  max={6}
                  on={(patternSize) => e.pref({ patternSize })}
                />
              )}
            </div>
          </div>
        )}
        <div className={s.row}>
          <strong>Sidebars & tools</strong>
          <div className={s.line}>
            <div className={s.mode}>
              <button
                aria-pressed={!p.panelTint}
                onClick={() => e.pref({ panelTint: undefined })}
              >
                Match canvas
              </button>
              <button
                aria-pressed={!!p.panelTint}
                onClick={() => e.pref({ panelTint: p.panelTint ?? e.bg })}
              >
                <SlidersHorizontal />
                Tint
              </button>
            </div>
            {p.panelTint && (
              <ColorField
                label="Panel tint"
                color={p.panelTint}
                on={(panelTint) => e.pref({ panelTint })}
              />
            )}
          </div>
        </div>
        <div className={s.row}>
          <strong>Accent color</strong>
          <div className={s.swatches}>
            {Object.entries({
              Blue: "#2d75e5",
              Forest: "#39745f",
              Plum: "#8755b9",
              Rose: "#bc4166",
              Clay: "#b95f35",
            }).map(([name, color]) => (
              <button
                key={name}
                aria-label={name + " accent"}
                title={name}
                aria-pressed={(p.accent || "#2d75e5") === color}
                style={{ backgroundColor: color, color: "white" }}
                onClick={() => e.pref({ accent: color })}
              >
                {(p.accent || "#2d75e5") === color && <Check />}
              </button>
            ))}
          </div>
        </div>
        <button
          className={s.reset}
          onClick={() =>
            e.pref({
              writingFont: "Koshi Ink",
              fontInMenus: false,
              theme: "System",
              paper: "Off-white",
              background: "#fbf6ee",
              accent: undefined,
              pattern: undefined,
              patternColor: undefined,
              patternOpacity: undefined,
              patternSpacing: undefined,
              patternSize: undefined,
              panelTint: undefined,
            })
          }
        >
          <RotateCcw />
          Reset appearance
        </button>
      </div>
    </div>
  );
}
