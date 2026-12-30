import { mix, isDark } from "../editor/appearance";
import type { Rect } from "../editor/model";

// The sheet and the turned flap share the same curved outer edge.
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
    p.bezierCurveTo(u(0.025), v(0.68), u(0.53), v(0.085), u(1.18), bottom);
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
  flap.bezierCurveTo(u(0.85), v(0.1), u(0.81), v(0.4), u(0.84), v(0.69));
  flap.quadraticCurveTo(u(0.53), v(0.62), right, v(0.94));
  flap.closePath();
  return { sheet, flap, right, bottom, size };
}

export function drawFold(
  c: CanvasRenderingContext2D,
  fold: NonNullable<ReturnType<typeof paperFold>>,
  zoom: number,
  shadow: boolean,
  color = "#fffdf5",
) {
  const { sheet, flap, right, bottom, size } = fold;
  c.save();
  c.clip(sheet);
  if (shadow) {
    c.shadowColor = "#27190466";
    c.shadowOffsetX = -size * zoom * 0.075;
    c.shadowOffsetY = -size * zoom * 0.04;
    c.shadowBlur = size * zoom * 0.15;
  }
  const back = mix(color, "#fffdf6", isDark(color) ? 0.26 : 0.12);
  const shade = c.createLinearGradient(
    right - size * 0.84,
    bottom - size * 0.69,
    right - size * 0.39,
    bottom - size * 0.1,
  );
  shade.addColorStop(0, mix(back, "#442b12", 0.22));
  shade.addColorStop(0.38, back);
  shade.addColorStop(0.64, mix(back, "#ffffff", 0.48));
  shade.addColorStop(0.94, mix(back, "#523417", 0.29));
  shade.addColorStop(1, mix(back, "#422913", 0.43));
  c.fillStyle = shade;
  c.fill(flap);
  c.restore();
}
