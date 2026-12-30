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
// A very small lifted corner, using the same silhouette for both the photo
// and its existing shadow. The rest of the print and source crop are unchanged.
function paperCorner(x: number, y: number, w: number, h: number, amount: number) {
  const right = x + w, bottom = y + h;
  const path = new Path2D();
  path.moveTo(x, y);
  path.lineTo(right, y);
  path.lineTo(right, bottom - amount);
  path.quadraticCurveTo(right, bottom - amount * 0.46, right - amount * 0.13, bottom - amount * 0.26);
  path.quadraticCurveTo(right - amount * 0.64, bottom - amount * 0.025, right - amount * 1.7, bottom);
  path.lineTo(x, bottom);
  path.closePath();
  return path;
}
export function photo(c: C, s: Shape, o: Paint) {
  const p = s.photo!,
    { w, h } = s,
    m = Math.min(w, h),
    inner = photoInnerBounds(w, h, p),
    { x, y, w: iw, h: ih } = inner,
    right = x + iw,
    bottom = y + ih,
    curl = Math.min(Math.min(iw, ih) * (p.lift ? 0.064 : 0.051), 22),
    // Dense zoomed-out boards retain the cheap rectangular path when the
    // corner curl would be less than a screen pixel.
    paper = curl * o.z > 1 ? paperCorner(x, y, iw, ih, curl) : null,
    detail = m * o.z > 145,
    shadow = o.shadows && p.shadow && detail;
  const img = o.image?.(s),
    t = o.motion?.(s) ?? 1;
  c.translate(0, m * ((1 - t) * -0.024 - (o.drag ? 0.012 : 0)));
  // The raised tip casts a small, soft crescent beneath the corner. It is
  // within the existing paint bounds and disabled by the Shadow control.
  if (shadow && curl * o.z > 3) {
    c.save();
    const underside = c.createLinearGradient(right - curl, bottom - curl * .24, right, bottom + curl * .48);
    underside.addColorStop(0, "#191e2a25");
    underside.addColorStop(1, "#191e2a00");
    c.fillStyle = underside;
    c.beginPath();
    c.moveTo(right - curl * 1.7, bottom);
    c.quadraticCurveTo(right - curl * .58, bottom + curl * .44, right + curl * .08, bottom + curl * .14);
    c.quadraticCurveTo(right + curl * .04, bottom - curl * .38, right - curl * .1, bottom - curl * .5);
    c.closePath();
    c.fill();
    c.restore();
  }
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
  // A narrow curved highlight follows the raised edge without painting a
  // bright triangular fold over the picture. This also renders in exports.
  if (paper) {
    c.save();
    c.clip(paper);
    const light = c.createLinearGradient(right - curl * 0.9, bottom - curl * 0.65, right, bottom);
    light.addColorStop(0, "#e8d8be00");
    light.addColorStop(1, "#e8d8be7a");
    c.fillStyle = light;
    c.beginPath();
    c.moveTo(right, bottom - curl);
    c.quadraticCurveTo(right - curl * 0.33, bottom - curl * 0.2, right - curl * 1.65, bottom);
    c.lineTo(right, bottom);
    c.closePath();
    c.fill();
    c.strokeStyle = "#ecdfc369";
    c.lineWidth = curl * .1;
    c.beginPath();
    c.moveTo(right - curl * 1.25, bottom - curl * .014);
    c.quadraticCurveTo(right - curl * .54, bottom - curl * .065, right - curl * .13, bottom - curl * .26);
    c.quadraticCurveTo(right, bottom - curl * .46, right, bottom - curl * .85);
    c.stroke();
    c.restore();
  }
  if (o.clips) tape(c, s);
}
