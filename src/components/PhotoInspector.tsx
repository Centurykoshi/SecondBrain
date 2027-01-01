import { ImagePalette } from "./ImagePalette";
import { useId, type CSSProperties, type ReactNode } from "react";
import {
  ChevronDown,
  Copy,
  Maximize2,
  FlipHorizontal,
  FlipVertical,
  RotateCcw,
} from "lucide-react";
import type { Editor } from "../editor/Editor";
import { natural, type Photo, type Shape } from "../editor/model";
import s from "./PhotoInspector.module.css";

const percent = (n: number) => `${Math.round(n * 100)}%`;
const angle = (n: number) => `${Math.round(n)}°`;
const scale = (n: number) => `${Number(n.toFixed(2))}×`;

type ChangePhoto = (patch: Partial<Photo>) => void;
function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className={s.group} role="group" aria-labelledby={id}>
      <h4 id={id}>{title}</h4>
      {children}
    </div>
  );
}
function PhotoRange({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  format = percent,
  on,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  format?: (v: number) => string;
  on: (v: number) => void;
}) {
  const id = useId();
  const fill =
    max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) * 100 : 0;
  return (
    <div className={s.range}>
      <div className={s.rangeHead}>
        <label htmlFor={id}>{label}</label>
        <output aria-hidden="true">{format(value)}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={format(value)}
        style={{ "--fill": `${fill}%` } as CSSProperties}
        onChange={(ev) => on(ev.target.valueAsNumber)}
      />
    </div>
  );
}
export function PhotoSwitch({
  label,
  checked,
  on,
}: {
  label: string;
  checked: boolean;
  on: (v: boolean) => void;
}) {
  return (
    <label className={s.switch}>
      <span>{label}</span>
      <input
        role="switch"
        type="checkbox"
        checked={checked}
        onChange={(ev) => on(ev.target.checked)}
      />
      <span className={s.switchTrack} aria-hidden="true" />
    </label>
  );
}
export function TapeControl({
  enabled,
  size,
  on,
  automatic,
}: {
  enabled: boolean;
  size: number;
  automatic?: boolean;
  on: (patch: { enabled?: boolean; size?: number }) => void;
}) {
  return (
    <div className={s.tape}>
      <label className={s.switch}>
        <span className={s.strip} aria-hidden="true" />
        {automatic ? "Automatic tape" : "Tape"}
        <input
          role="switch"
          type="checkbox"
          checked={enabled}
          onChange={(event) => on({ enabled: event.target.checked })}
        />
        <span className={s.switchTrack} aria-hidden="true" />
      </label>
      {enabled && (
        <PhotoRange
          label="Tape size"
          min={0.4}
          max={2}
          value={size}
          format={scale}
          on={(size) => on({ size })}
        />
      )}
    </div>
  );
}
export function PhotoFields({
  p,
  change,
  automatic,
}: {
  p: Photo;
  change: ChangePhoto;
  automatic?: boolean;
}) {
  return (
    <Group title="Attachment & paper">
      <TapeControl
        automatic={automatic}
        enabled={p.clip !== "None"}
        size={p.size}
        on={({ enabled, size }) =>
          change(
            size !== undefined
              ? { size }
              : { clip: enabled ? "Masking tape" : "None" },
          )
        }
      />
      <div className={s.switches}>
        <PhotoSwitch
          label="Shadow"
          checked={p.shadow}
          on={(shadow) => change({ shadow })}
        />
        <PhotoSwitch
          label="Animate"
          checked={p.animate}
          on={(animate) => change({ animate })}
        />
      </div>
    </Group>
  );
}
const adjustments = [
  "brightness",
  "contrast",
  "saturation",
  "grayscale",
  "blur",
] as const;
export function PhotographInspector({ e, item }: { e: Editor; item: Shape }) {
  const p = item.photo!;
  const crop = p.crop;
  const changed = adjustments.filter((k) => p[k] !== natural[k]).length;
  return (
    <div className={s.inspector}>
      <div className={s.title}>
        <h3>Photograph</h3>
        {item.asset && (
          <button title="Open full view" onClick={() => e.viewPhoto(item.asset!)}>
            <Maximize2 aria-hidden /> Full view
          </button>
        )}
      </div>
      {item.asset && <ImagePalette e={e} item={item} key={item.asset} />}
      <PhotoFields p={p} change={(value) => e.photoChange(value)} />
      <Group title="Transform">
        <div className={s.actionRow}>
          <button
            aria-label="Flip horizontal"
            title="Flip horizontal"
            onClick={() => e.action("Flip X")}
          >
            <FlipHorizontal />
            <span>Flip H</span>
          </button>
          <button
            aria-label="Flip vertical"
            title="Flip vertical"
            onClick={() => e.action("Flip Y")}
          >
            <FlipVertical />
            <span>Flip V</span>
          </button>
          <button
            aria-label="Reset photo"
            title="Reset photo to defaults"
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
            <span>Reset</span>
          </button>
        </div>
        <PhotoRange
          label="Rotation"
          min={-180}
          max={180}
          step={1}
          value={(item.rotation * 180) / Math.PI}
          format={angle}
          on={(v) => e.change({ rotation: (v * Math.PI) / 180 }, "rotate")}
        />
        <PhotoRange
          label="Opacity"
          value={item.opacity}
          on={(opacity) => e.change({ opacity }, "alpha")}
        />
        <PhotoRange
          label="Crop"
          min={0.1}
          value={crop.w}
          on={(w) =>
            e.photoChange({ crop: { x: (1 - w) / 2, y: (1 - w) / 2, w, h: w } })
          }
        />
        {(["x", "y"] as const).map((k) => {
          const max = Math.max(0, 1 - (k === "x" ? crop.w : crop.h));
          if (max <= 0) return null;
          return (
            <PhotoRange
              key={k}
              label={`Crop ${k.toUpperCase()}`}
              max={max}
              value={crop[k]}
              on={(v) => e.photoChange({ crop: { ...crop, [k]: v } })}
            />
          );
        })}
      </Group>
      <details className={s.adjustments}>
        <summary>
          <span>Image adjustments</span>
          {changed > 0 && <small>{changed} edited</small>}
          <ChevronDown aria-hidden="true" />
        </summary>
        <div className={s.adjustmentFields}>
          {adjustments.map((k) => (
            <PhotoRange
              key={k}
              label={k[0].toUpperCase() + k.slice(1)}
              max={k === "blur" ? 18 : k === "grayscale" ? 1 : 2}
              value={p[k]}
              format={
                k === "blur" ? (v) => `${Math.round(v * 10) / 10} px` : percent
              }
              on={(v) => e.photoChange({ [k]: v })}
            />
          ))}
        </div>
      </details>
      <button className={s.raw} onClick={() => e.exportImage("raw")}>
        <Copy aria-hidden="true" />
        Copy raw photo
      </button>
    </div>
  );
}
