import { mix, isDark } from "../editor/appearance";
import type { Rect } from "../editor/model";

// One paper-space tile stays still when the camera moves. Share it across
// the editor and exports instead of generating noise per note or frame.
let fibers: CanvasPattern | null = null;
function grain(c: CanvasRenderingContext2D) {
  if (fibers) return fibers;
  const tile = document.createElement("canvas");
  tile.width = tile.height = 192;
  const ctx = tile.getContext("2d")!;
  let seed = 761;
  const sample = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pixels = ctx.createImageData(192, 192);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const tone = sample() + sample() - 1;
    const light = tone > 0;
    pixels.data[i] = light ? 255 : 64;
    pixels.data[i + 1] = light ? 253 : 49;
    pixels.data[i + 2] = light ? 239 : 31;
    pixels.data[i + 3] = Math.abs(tone) * (light ? 52 : 28);
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.lineWidth = 0.55;
  for (let i = 0; i < 480; i++) {
    const x = sample() * 192,
      y = sample() * 192;
    ctx.strokeStyle = i % 2 ? "#65452614" : "#fffef644";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + sample() * 5 - 2.5, y + sample() * 3 - 1.5);
    ctx.stroke();
  }
  fibers = c.createPattern(tile, "repeat");
  return fibers;
}

export function noteGrain(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  sheet?: Path2D,
) {
  const texture = grain(c);
  if (!texture) return;
  c.save();
  c.globalAlpha *= 0.58;
  c.fillStyle = texture;
  if (sheet) c.fill(sheet);
  else c.fillRect(0, 0, w, h);
  c.restore();
}

// The sheet and its reverse meet along a slightly bowed diagonal crease.
export function paperFold(
  { x, y, w, h }: Rect,
  zoom: number,
  extra = false,
  limit = Infinity,
) {
  const size = Math.min(
    Math.min(w, h) * (extra ? 0.21 : 0.145),
    extra ? 84 : 58,
    limit,
  );
  if (size * zoom < 2) return;
  const right = x + w,
    bottom = y + h;
  const u = (t: number) => right - size * t;
  const v = (t: number) => bottom - size * t;
  const edge = (p: Path2D) =>
    p.quadraticCurveTo(u(0.49), v(0.39), u(1.08), bottom);
  const sheet = new Path2D();
  sheet.moveTo(x, y);
  sheet.lineTo(right, y);
  sheet.lineTo(right, v(0.94));
  edge(sheet);
  sheet.lineTo(x, bottom);
  sheet.closePath();
  const flap = new Path2D();
  flap.moveTo(right, v(0.94));
  edge(flap);
  flap.quadraticCurveTo(u(0.94), v(0.45), u(0.93), v(0.965));
  flap.quadraticCurveTo(u(0.43), v(0.89), right, v(0.94));
  flap.closePath();
  return { sheet, flap, right, bottom, size };
}

export function drawFold(
  c: CanvasRenderingContext2D,
  fold: NonNullable<ReturnType<typeof paperFold>>,
  zoom: number,
  shadow: boolean,
  color = "#f4eddd",
) {
  const { sheet, flap, right, bottom, size } = fold;
  c.save();
  c.clip(sheet);
  c.save();
  if (shadow) {
    c.shadowColor = "#291e124f";
    c.shadowOffsetX = -size * zoom * 0.036;
    c.shadowOffsetY = -size * zoom * 0.018;
    c.shadowBlur = size * zoom * 0.068;
  }
  const back = isDark(color)
    ? mix(color, "#efe3ce", 0.23)
    : mix(color, "#80633b", 0.13);
  // A broad, low-contrast change in tone, with a thin compressed edge.
  const shade = c.createLinearGradient(
    right - size * 0.93,
    bottom - size * 0.965,
    right - size * 0.5,
    bottom - size * 0.415,
  );
  shade.addColorStop(0, mix(back, "#fffaf0", 0.09));
  shade.addColorStop(0.94, back);
  shade.addColorStop(1, mix(back, "#61472a", 0.16));
  c.fillStyle = shade;
  c.fill(flap);
  c.restore();
  if (size * zoom > 8) {
    const texture = grain(c);
    if (texture) {
      c.fillStyle = texture;
      c.fill(flap);
    }
  }
  c.restore();
}
