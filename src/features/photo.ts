import { tapeBounds } from "../editor/clip";
import type { Shape } from "../editor/model";
import type { Paint } from "../editor/render";
type C = CanvasRenderingContext2D;

// A single sheet of slightly translucent stationery tape. No bitmap cache,
// shadow pass, or per-frame random texture: board and export share this draw.
function tape(c: C, s: Shape) {
  const p = s.photo!;
  if (p.clip === "None") return;
  const { mid, y, width, height, angle } = tapeBounds(s.w, s.h, p);
  c.save();
  c.translate(mid, y);
  c.rotate(angle);
  c.scale(width, height);
  c.fillStyle = "#d7cba9bb";
  c.beginPath();
  c.moveTo(-0.5, -0.5);
  c.lineTo(0.5, -0.5);
  c.lineTo(0.49, -0.25);
  c.lineTo(0.5, 0);
  c.lineTo(0.489, 0.25);
  c.lineTo(0.5, 0.5);
  c.lineTo(-0.5, 0.5);
  c.lineTo(-0.489, 0.25);
  c.lineTo(-0.5, 0);
  c.lineTo(-0.49, -0.25);
  c.closePath();
  c.fill();
  c.restore();
}
export function photo(c: C, s: Shape, o: Paint) {
  const p = s.photo!,
    { w, h } = s,
    m = Math.min(w, h),
    edge = m * p.border,
    detail = m * o.z > 145,
    shadow = o.shadows && p.shadow && detail;
  const img = o.image?.(s),
    t = o.motion?.(s) ?? 1;
  c.translate(0, m * ((1 - t) * -0.024 - (o.drag ? 0.012 : 0)));
  c.save();
  if (shadow) {
    c.shadowBlur = m * o.z * (o.drag ? 0.06 : 0.027);
    c.shadowOffsetY = m * o.z * (o.drag ? 0.03 : 0.011);
    c.shadowColor = "#191e2a38";
  }
  c.fillStyle = "#fff";
  c.fillRect(0, 0, w, h);
  c.restore();
  if (img) {
    const { crop: r } = p;
    c.save();
    c.beginPath();
    c.rect(edge, edge, w - edge * 2, h - edge * 2);
    c.clip();
    if (
      p.brightness !== 1 ||
      p.contrast !== 1 ||
      p.grayscale ||
      p.blur ||
      p.saturation !== 1
    )
      c.filter =
        "brightness(" +
        p.brightness +
        ") contrast(" +
        p.contrast +
        ") saturate(" +
        p.saturation +
        ") grayscale(" +
        p.grayscale +
        ") blur(" +
        p.blur * o.z +
        "px)";
    c.drawImage(
      img,
      r.x * img.width,
      r.y * img.height,
      r.w * img.width,
      r.h * img.height,
      edge,
      edge,
      w - edge * 2,
      h - edge * 2,
    );
    c.restore();
  } else {
    c.fillStyle = "#e0e4e9";
    c.fillRect(edge, edge, w - 2 * edge, h - 2 * edge);
  }
  if (p.lift) {
    c.fillStyle = "#eee";
    c.beginPath();
    c.moveTo(w - m * 0.055, h);
    c.lineTo(w, h - m * 0.055);
    c.lineTo(w, h);
    c.fill();
  }
  if (o.clips) tape(c, s);
}
