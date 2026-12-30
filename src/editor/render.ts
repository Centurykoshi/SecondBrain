import { paperFold, drawFold } from "../features/paperFold";
import { getStroke } from "perfect-freehand";
import { isInk, isText, px, type Shape, type Rect } from "./model";
import { vertices } from "./geometry";
import { photo, tape } from "../features/photo";
type C = CanvasRenderingContext2D;
export function texture(c: C, r: Rect, kind: string, z: number, style?: {ink:string;spacing:number;size:number}) {
  if (!["Dots", "Squares", "Notebook"].includes(kind)) return;
  const step =
    (style?.spacing ?? (kind === "Notebook" ? 32 : 20)) *
    Math.max(1, Math.pow(2, Math.ceil(Math.log2(10 / z))));
  const a = Math.floor(r.x / step) * step,
    b = Math.floor(r.y / step) * step;
  c.save();
  c.strokeStyle = style?.ink ?? (kind === "Notebook" ? "#4996db50" : "#8290a33a");
  c.fillStyle = style?.ink ?? "#8794a680";
  c.lineWidth = 1 / z;
  if (kind==="Dots" && style) {
    const radius=style.size/(2*z);
    for(let x=a;x<r.x+r.w;x+=step){
      c.beginPath();
      for(let y=b;y<r.y+r.h;y+=step){
        c.moveTo(x+radius,y);
        c.arc(x,y,radius,0,Math.PI*2);
      }
      c.fill();
    }
    c.restore();
    return;
  }
  c.beginPath();
  for (let x = a; x < r.x + r.w; x += step) {
    if (kind === "Dots") {
      for (let y = b; y < r.y + r.h; y += step)
        c.fillRect(x, y, 1.8 / z, 1.8 / z);
    } else if (kind === "Squares") {
      c.moveTo(x, b);
      c.lineTo(x, r.y + r.h);
    }
  }
  if (kind !== "Dots")
    for (let y = b; y < r.y + r.h; y += step) {
      c.moveTo(a, y);
      c.lineTo(r.x + r.w, y);
    }
  c.stroke();
  c.restore();
}
export const font = (s: Shape, n: number) =>
  (s.italic ? "italic " : "") + (s.bold ? "bold " : "") + n + "px " + s.font;
export function layout(c: C, s: Shape) {
  const note = s.kind === "note",
    pad = note ? Math.min(s.w, s.h) * 0.08 : 0,
    w = Math.max(1, s.w - 2 * pad);
  let n = s.fontSize,
    lines: string[] = [];
  do {
    c.font = font(s, n);
    lines = [];
    for (const paragraph of (s.text || "").split("\n")) {
      let line = "";
      for (const word of paragraph.split(/(\s+)/)) {
        if (line && c.measureText(line + word).width > w) {
          lines.push(line.trimEnd());
          line = "";
        }
        if (c.measureText(word).width > w) {
          for (const letter of word) {
            if (line && c.measureText(line + letter).width > w) {
              lines.push(line);
              line = "";
            }
            line += letter;
          }
        } else line += word;
      }
      lines.push(line);
    }
    if (!note || !s.fit || n <= 7 || lines.length * n * 1.25 <= s.h - pad * 2)
      break;
    n = Math.max(7, n - 2);
  } while (true);
  return { n, lines, pad, h: lines.length * n * 1.25 };
}
const cache = new WeakMap<Shape, Path2D>();
export function strokeSamples(s: Shape) {
  return getStroke(s.points || [], {
    size: px(s),
    thinning: s.kind === "highlighter" || !s.pressure ? 0 : 0.6,
    smoothing: s.smooth,
    streamline: s.smooth * 0.75,
    simulatePressure: !s.points?.some((p) => p[2] !== 0.5),
    last: true,
    start: { taper: s.taper * px(s) * 5 },
    end: { taper: s.taper * px(s) * 5 },
  });
}
function path(s: Shape) {
  const cached = cache.get(s);
  if (cached) return cached;
  const p = new Path2D(),
    { w, h } = s;
  if (s.points) {
    if (isInk(s) && s.kind !== "outline" && s.dash === "Draw") {
      const pts = strokeSamples(s);
      if (pts.length) {
        p.moveTo(pts[0][0], pts[0][1]);
        for (let i = 0; i < pts.length; i++) {
          const [x, y] = pts[i],
            [u, v] = pts[(i + 1) % pts.length];
          p.quadraticCurveTo(x, y, (x + u) / 2, (y + v) / 2);
        }
        p.closePath();
      }
    } else {
      for (const [x, y] of s.points) p.lineTo(x, y);
      if (s.kind === "outline") p.closePath();
    }
  } else if (s.kind === "circle" || s.kind === "ellipse")
    p.ellipse(
      w / 2,
      h / 2,
      w / 2,
      h / 2,
      s.dash === "Draw" ? 0.013 : 0,
      0,
      2 * Math.PI,
    );
  else if (s.kind === "rounded")
    p.roundRect(0, 0, w, h, Math.min(w / 3, h / 3, 20));
  else {
    const v = ["rectangle", "frame"].includes(s.kind)
      ? [
          { x: 0, y: 0 },
          { x: w, y: 0 },
          { x: w, y: h },
          { x: 0, y: h },
        ]
      : vertices(s);
    p.moveTo(v[0].x, v[0].y);
    v.forEach((a, i) => {
      const b = v[(i + 1) % v.length],
        d = Math.min(4, Math.max(w, h) * 0.02) * (i % 2 ? 1 : -1);
      if (s.dash === "Draw" && s.kind !== "frame")
        p.quadraticCurveTo((a.x + b.x) / 2 + d, (a.y + b.y) / 2 - d, b.x, b.y);
      else p.lineTo(b.x, b.y);
    });
    p.closePath();
  }
  cache.set(s, p);
  return p;
}
export type Paint = {
  z: number;
  clips: boolean;
  shadows: boolean;
  image?: (s: Shape) => ImageBitmap | undefined;
  editing?: string;
  motion?: (s: Shape) => number;
  drag?: boolean;
  dark?: boolean;
};
/** Quiet paper link with a miniature layout generated from the real target page. */
function paintPortal(c: C, s: Shape, o: Paint) {
  const { w, h } = s,
    pad = Math.min(w, h) * 0.055;
  if (!s.portal) return;
  c.save();
  if (s.shadow && o.shadows) {
    c.shadowColor = "#12121224";
    c.shadowBlur = 6 * o.z;
    c.shadowOffsetY = 2 * o.z;
  }
  c.fillStyle = s.paper;
  c.beginPath();
  c.roundRect(0, 0, w, h, Math.min(pad, 5));
  c.fill();
  c.restore();
  c.save();
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  const previewW = w - pad * 2,
    previewH = Math.max(1, h * 0.57),
    px = pad,
    py = pad;
  c.fillStyle = "#eae5d9";
  c.fillRect(px, py, previewW, previewH);
  const size = Math.max(1, Math.min(previewW, previewH) * 0.9);
  const x = px + (previewW - size) / 2,
    y = py + (previewH - size) / 2;
  for (const item of s.portal.preview) {
    const ix = x + item.x * size,
      iy = y + item.y * size;
    const iw = Math.max(0.6, item.w * size),
      ih = Math.max(0.6, item.h * size);
    c.globalAlpha *= item.kind === "ink" ? 0.68 : 0.9;
    c.fillStyle = item.color;
    if (item.kind === "image") {
      c.fillRect(ix, iy, iw, ih);
      c.fillStyle = "#ffffff66";
      c.fillRect(ix + iw * 0.09, iy + ih * 0.13, iw * 0.82, ih * 0.07);
    } else if (item.kind === "note") {
      c.fillRect(ix, iy, iw, ih);
      c.fillStyle = "#5d625b66";
      for (let j = 1; j <= 2; j++)
        c.fillRect(
          ix + iw * 0.13,
          iy + ih * j * 0.24,
          iw * 0.7,
          Math.max(0.4, ih * 0.05),
        );
    } else c.fillRect(ix, iy, iw, ih);
    c.globalAlpha /= item.kind === "ink" ? 0.68 : 0.9;
  }
  c.textBaseline = "middle";
  c.textAlign = "left";
  c.fillStyle = s.color;
  const n = Math.max(1, Math.min(s.fontSize, h * 0.1));
  c.font = "bold " + n + "px Arial";
  c.fillText(
    s.text || "Linked paper",
    pad,
    py + previewH + (h - previewH - py) * 0.31,
    w - pad * 3.3,
  );
  c.font = Math.max(1, Math.min(n * 0.72, h * 0.07)) + "px Arial";
  c.fillText("Linked paper · double-click", pad, h - pad * 1.9, w - pad * 2);
  c.strokeStyle = s.color;
  c.lineWidth = Math.max(0.5, n * 0.08);
  c.lineJoin = "round";
  c.lineCap = "round";
  const ax = w - pad * 1.6,
    ay = py + previewH + (h - previewH - py) * 0.31;
  c.beginPath();
  c.moveTo(ax - n * 0.22, ay - n * 0.3);
  c.lineTo(ax + n * 0.1, ay);
  c.lineTo(ax - n * 0.22, ay + n * 0.3);
  c.stroke();
  c.restore();
}
export function paint(c: C, s: Shape, o: Paint) {
  const { w, h } = s,
    ink = isInk(s),
    color =
      o.dark && s.color === "#1d1d20" && s.kind !== "note"
        ? "#f4f5fa"
        : s.color;
  c.save();
  c.translate(s.x + w / 2, s.y + h / 2);
  c.rotate(s.rotation);
  c.scale(s.flipX ? -1 : 1, s.flipY ? -1 : 1);
  c.translate(-w / 2, -h / 2);
  c.globalAlpha = s.opacity * (s.kind === "highlighter" ? 0.36 : 1);
  if (s.portal) paintPortal(c, s, o);
  else if (s.photo) photo(c, s, o);
  else if (isText(s)) {
    const text = o.editing !== s.id ? layout(c, s) : undefined;
    if (s.kind === "note") {
      // Keep the curl inside the blank margin when text fills the note.
      const margin = text ? h - Math.max(text.pad, (h-text.h)/2) - text.h : h;
      const fold = paperFold({x:0, y:0, w, h}, o.z, false, Math.max(0, margin));

      c.save();
      if (s.shadow && o.shadows) {
        c.shadowColor = "#12121233";
        c.shadowBlur = 7 * o.z;
        c.shadowOffsetY = 3 * o.z;
      }
      c.fillStyle = s.paper;
      if (fold) c.fill(fold.sheet);
      else c.fillRect(0, 0, w, h);
      c.restore();
      if (fold) drawFold(c, fold, o.z, s.shadow && o.shadows, s.paper);
      if (o.clips) tape(c, s);
    }
    if (text) {
      if (s.caption && s.kind === "text") {
        c.fillStyle = "#131820ba";
        c.beginPath();
        c.roundRect(-s.fontSize*.4, -s.fontSize*.2, w+s.fontSize*.8, h+s.fontSize*.4, s.fontSize*.24);
        c.fill();
      }
      const { n, lines, pad, h: height } = text;
      c.beginPath();
      c.rect(0, 0, w, h);
      c.clip();
      c.fillStyle = color;
      c.textBaseline = "middle";
      c.textAlign = s.align;
      const x =
        s.align === "center" ? w / 2 : s.align === "left" ? pad : w - pad;
      lines.forEach((line, i) => {
        const y =
          (s.kind === "note" ? Math.max(pad, (h - height) / 2) : 0) +
          (i + 0.5) * n * 1.25;
        c.fillText(line, x, y);
        if (s.underline) {
          const l = c.measureText(line).width;
          c.fillRect(
            x - (s.align === "center" ? l / 2 : s.align === "right" ? l : 0),
            y + n * 0.45,
            l,
            n * 0.055,
          );
        }
      });
    }
  } else {
    const p = path(s),
      d = px(s);
    c.strokeStyle = c.fillStyle = color;
    c.lineWidth = d;
    c.lineJoin = c.lineCap = "round";
    if (s.dash === "Dashed") c.setLineDash([d * 3, d * 2]);
    if (s.dash === "Dotted") c.setLineDash([0.01, d * 2.4]);
    if (ink && s.kind !== "outline" && s.dash === "Draw") c.fill(p);
    else {
      if ((!s.points || s.kind === "outline") && s.fill !== "None") {
        c.save();
        c.clip(p);
        c.fillStyle = s.fill === "Solid" ? color : "#fff";
        c.fillRect(0, 0, w, h);
        if (s.fill === "Pattern") {
          c.setLineDash([]);
          c.lineWidth = 1.7;
          c.beginPath();
          for (let x = -h; x < w; x += Math.max(9, (w + h) / 1600)) {
            c.moveTo(x, h);
            c.lineTo(x + h, 0);
          }
          c.stroke();
        }
        c.restore();
      }
      c.stroke(p);
      if (s.kind === "arrow" && s.points) {
        const [[a, b], [x, y]] = s.points;
        c.translate(x, y);
        c.rotate(Math.atan2(y - b, x - a));
        const l = Math.min(Math.hypot(y - b, x - a) * 0.45, 10 + d * 2);
        c.setLineDash([]);
        c.beginPath();
        c.moveTo(-l, -l * 0.65);
        c.lineTo(0, 0);
        c.lineTo(-l, l * 0.65);
        c.stroke();
      }
    }
  }
  c.restore();
}
