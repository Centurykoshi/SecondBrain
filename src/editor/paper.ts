import type { Rect } from "./model";

// World-aligned subdivisions fade in between octaves. At each boundary
// the previous half steps become the new main grid without a position jump.
export function paperMetrics(zoom: number, spacing: number) {
  const octave = Math.floor(Math.log2(zoom));
  const ratio = zoom / 2 ** octave;
  const t = Math.min(1, Math.max(0, (ratio - 1.1) / 0.88));
  const fine = Math.min(1.08, Math.max(0.52, zoom ** -0.32));
  return { step: spacing / 2 ** octave, fade: t * t * (3 - 2 * t), fine };
}

export function texture(
  c: CanvasRenderingContext2D,
  r: Rect,
  kind: string,
  z: number,
  style?: { ink: string; spacing: number; size: number; margin?: string },
  adaptive = true,
) {
  if (kind !== "Dots" && kind !== "Squares" && kind !== "Notebook") return;
  const ruled = kind === "Notebook",
    dots = kind === "Dots";
  const spacing = style?.spacing ?? (ruled ? 32 : 20);
  const { step, fade, fine } = paperMetrics(adaptive ? z : 1, spacing);
  const scale = adaptive ? z : 1;
  const alpha = c.globalAlpha;
  const right = r.x + r.w,
    bottom = r.y + r.h;
  const first = (v: number, delta: number) => Math.floor(v / delta) * delta;
  c.save();
  c.strokeStyle = c.fillStyle =
    style?.ink ?? (ruled ? "#4e89c34d" : "#8290a33a");
  c.lineWidth = ((ruled ? 0.85 : 0.78) * fine) / scale;
  const startX = first(r.x, step),
    startY = first(r.y, step);
  const radius = ((style?.size ?? 1.8) * 0.5 * fine) / scale;
  for (const minor of [false, true]) {
    if (minor && fade === 0) break;
    c.globalAlpha = alpha * (minor ? fade : 1);
    const offset = minor ? step / 2 : 0;
    if (dots) {
      for (let x = startX; x <= right + radius; x += step) {
        c.beginPath();
        for (let y = startY; y <= bottom + radius; y += step) {
          c.moveTo(x + radius, y + offset);
          c.arc(x, y + offset, radius, 0, 2 * Math.PI);
          if (minor) {
            for (const dy of [0, offset]) {
              c.moveTo(x + offset + radius, y + dy);
              c.arc(x + offset, y + dy, radius, 0, 2 * Math.PI);
            }
          }
        }
        c.fill();
      }
    } else {
      c.beginPath();
      if (!ruled)
        for (let x = startX + offset; x <= right; x += step) {
          c.moveTo(x, r.y);
          c.lineTo(x, bottom);
        }
      for (let y = startY + offset; y <= bottom; y += step) {
        c.moveTo(r.x, y);
        c.lineTo(right, y);
      }
      c.stroke();
    }
  }
  if (ruled) {
    // A printed margin is attached to the sheet, independent of the camera.
    const width = spacing * 24;
    c.strokeStyle = style?.margin ?? "#ca685e66";
    c.globalAlpha = alpha * Math.min(1, scale * 6);
    c.lineWidth = (1.05 * fine) / scale;
    c.beginPath();
    for (
      let x = first(r.x - spacing * 2, width) + spacing * 2;
      x <= right;
      x += width
    ) {
      c.moveTo(x, r.y);
      c.lineTo(x, bottom);
    }
    c.stroke();
  }
  c.restore();
}
