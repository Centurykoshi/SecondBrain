import { paperFold, drawFold } from "./paperFold";
import { attachment, photoInnerBounds, tapeBounds } from "../editor/clip";
import type { Shape } from "../editor/model";
import type { Paint } from "../editor/render";
type C = CanvasRenderingContext2D;

// A single sheet of slightly translucent stationery tape. No bitmap cache,
// shadow pass, or per-frame random texture: board and export share this draw.
export function tape(c: C, s: Shape) {
  const p = attachment(s);
  if (!p) return;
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
  // Sparse fixed fibers keep the grain still while panning and exporting.
  if (width > 36) {
    c.clip();
    c.fillStyle = "#fff9e42e";
    c.fillRect(-0.5, -0.5, 1, 0.05);
    c.fillStyle = "#74512a20";
    c.fillRect(-0.5, 0.45, 1, 0.05);
    for (let i = 0; i < 15; i++) {
      c.fillStyle = i % 2 ? "#fffdf72b" : "#73501e12";
      c.fillRect(((i * 37) % 91) / 100 - 0.5, i / 16 - 0.44, 0.16, 0.025);
    }
  }
  c.restore();
}
export function photo(c: C, s: Shape, o: Paint) {
  const p = s.photo!,
    { w, h } = s,
    m = Math.min(w, h),
    inner = photoInnerBounds(w, h, p),
    { x, y, w: iw, h: ih } = inner,
    fold = paperFold(inner, o.z, p.lift),
    paper = fold?.sheet,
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
  // Keep the old backing under transparent pixels, but never paint a frame.
  c.fillStyle = "#fff";
  if (paper) c.fill(paper);
  else c.fillRect(x, y, iw, ih);
  c.restore();
  if (img) {
    const { crop: r } = p;
    c.save();
    if (paper) c.clip(paper);
    else {
      c.beginPath();
      c.rect(x, y, iw, ih);
      c.clip();
    }
    if (
      p.brightness !== 1 ||
      p.contrast !== 1 ||
      p.grayscale ||
      p.blur ||
      p.saturation !== 1
    )
      c.filter =
        "brightness(" + p.brightness + ") contrast(" + p.contrast +
        ") saturate(" + p.saturation + ") grayscale(" + p.grayscale +
        ") blur(" + p.blur * o.z + "px)";
    c.drawImage(img, r.x * img.width, r.y * img.height, r.w * img.width, r.h * img.height, x, y, iw, ih);
    c.restore();
  } else {
    c.fillStyle = "#e0e4e9";
    if (paper) c.fill(paper);
    else c.fillRect(x, y, iw, ih);
  }
  if (fold) drawFold(c, fold, o.z, shadow);
  if (o.clips) tape(c, s);
}
