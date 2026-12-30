import RBush from "rbush";
import {
  type Camera,
  type Pt,
  type Rect,
  type Sample,
  type Shape,
  middle,
  px,
  isInk,
  uid,
} from "./model";
import { binderBounds, railBounds } from "./clip";
import { clamp } from "./numbers";
export { clamp };
export const screen = (c: Camera, p: Pt) => ({
  x: p.x * c.zoom + c.x,
  y: p.y * c.zoom + c.y,
});
export const world = (c: Camera, p: Pt) => ({
  x: (p.x - c.x) / c.zoom,
  y: (p.y - c.y) / c.zoom,
});
export function anchored(c: Camera, p: Pt, factor: number): Camera {
  const zoom = clamp(c.zoom * factor, 0.005, 64),
    a = world(c, p);
  return { version: 1, zoom, x: p.x - a.x * zoom, y: p.y - a.y * zoom };
}
export const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
export function rotate(p: Pt, o: Pt, r: number) {
  const c = Math.cos(r),
    s = Math.sin(r),
    x = p.x - o.x,
    y = p.y - o.y;
  return { x: o.x + c * x - s * y, y: o.y + s * x + c * y };
}
export const box = (a: Pt, b: Pt) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.max(0.001, Math.abs(b.x - a.x)),
  h: Math.max(0.001, Math.abs(b.y - a.y)),
});
export const expand = (r: Rect, d: number) => ({
  x: r.x - d,
  y: r.y - d,
  w: r.w + 2 * d,
  h: r.h + 2 * d,
});
export function union(rs: Rect[]): Rect {
  let x = Infinity,
    y = x,
    a = -x,
    b = -x;
  for (const r of rs) {
    x = Math.min(x, r.x);
    y = Math.min(y, r.y);
    a = Math.max(a, r.x + r.w);
    b = Math.max(b, r.y + r.h);
  }
  return rs.length ? { x, y, w: a - x, h: b - y } : { x: 0, y: 0, w: 1, h: 1 };
}
export function bounds(s: Shape, paint = false) {
  const c = middle(s),
    a = Math.abs(Math.cos(s.rotation)),
    b = Math.abs(Math.sin(s.rotation)),
    w = s.w * a + s.h * b,
    h = s.w * b + s.h * a;
  const extra = s.photo
    ? Math.min(s.w, s.h) * 0.19 * s.photo.size + 8
    : Math.max(px(s) * 2, s.kind === "arrow" ? 15 : 3);
  return expand({ x: c.x - w / 2, y: c.y - h / 2, w, h }, paint ? extra : 0);
}
export function local(s: Shape, p: Pt) {
  const q = rotate(p, middle(s), -s.rotation);
  return {
    x: s.flipX ? s.x + s.w - q.x : q.x - s.x,
    y: s.flipY ? s.y + s.h - q.y : q.y - s.y,
  };
}
export function absolute(s: Shape, x: number, y: number) {
  return rotate(
    { x: s.x + (s.flipX ? s.w - x : x), y: s.y + (s.flipY ? s.h - y : y) },
    middle(s),
    s.rotation,
  );
}
export function vertices(s: Shape): Pt[] {
  const n =
    s.kind === "triangle"
      ? 3
      : s.kind === "star"
        ? 10
        : s.kind === "diamond"
          ? 4
          : 6;
  return Array.from({ length: n }, (_, i) => {
    const r = s.kind === "star" && i % 2 ? 0.44 : 1,
      a = (i * Math.PI * 2) / n;
    return {
      x: (s.w * (1 + Math.sin(a) * r)) / 2,
      y: (s.h * (1 - Math.cos(a) * r)) / (n === 3 ? 1.5 : 2),
    };
  });
}
export function segment(p: Pt, a: Pt, b: Pt) {
  const x = b.x - a.x,
    y = b.y - a.y,
    t = clamp(((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1), 0, 1);
  return dist(p, { x: a.x + t * x, y: a.y + t * y });
}
export function hit(s: Shape, q: Pt, t: number) {
  const p = local(s, q),
    { x, y } = p,
    { w, h } = s,
    d = t + px(s) / 2;
  if (s.photo?.clip === "Wood binder") {
    const { mid, width, top, bottom } = binderBounds(w, h, s.photo);
    const reach = width * (y < -0.07 * width - t ? 0.28 : 0.5);
    if (Math.abs(x - mid) <= reach + t && y >= top - t && y <= bottom + t)
      return true;
  } else if (s.photo?.clip === "Horizontal wood") {
    const r = railBounds(w, h, s.photo);
    if (
      x >= r.x - t &&
      x <= r.x + r.w + t &&
      y >= r.y - r.h * 0.12 - t &&
      y <= r.y + r.h + t
    )
      return true;
  } else if (s.photo && s.photo.clip !== "None") {
    const size = Math.min(w, h) * s.photo.size,
      mid = w * { Left: 0.16, Center: 0.5, Right: 0.84 }[s.photo.place];
    if (
      Math.abs(x - mid) < 0.054 * size &&
      y >= -size * 0.06 &&
      y <= size * 0.15
    )
      return true;
  }
  if (x < -d || y < -d || x > w + d || y > h + d) return false;
  if (s.points) {
    if (s.kind === "outline" && s.fill !== "None") {
      let inside = false;
      for (let i = 0, j = s.points.length - 1; i < s.points.length; j = i++) {
        const [u, v] = s.points[i],
          [l, m] = s.points[j];
        if (v > y !== m > y && x < ((l - u) * (y - v)) / (m - v) + u)
          inside = !inside;
      }
      if (inside) return true;
    }
    let a = { x: s.points[0][0], y: s.points[0][1] };
    for (const [x, y] of s.points) {
      if (segment(p, a, { x, y }) <= d) return true;
      a = { x, y };
    }
    return false;
  }
  if (s.kind === "ellipse" || s.kind === "circle")
    return (
      Math.hypot((x - w / 2) / (w / 2 + t), (y - h / 2) / (h / 2 + t)) <= 1
    );
  if (["polygon", "star", "triangle", "diamond"].includes(s.kind)) {
    const v = vertices(s);
    let inside = false;
    for (let i = 0; i < v.length; i++) {
      const a = v[i],
        b = v[(i + 1) % v.length];
      if (segment(p, a, b) <= t) return true;
      if (
        a.y > y !== b.y > y &&
        x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
      )
        inside = !inside;
    }
    return inside;
  }
  if (s.kind === "rounded") {
    const r = Math.min(20, w / 2, h / 2);
    return dist(p, { x: clamp(x, r, w - r), y: clamp(y, r, h - r) }) <= r + t;
  }
  return s.kind !== "frame" || Math.min(x, y, w - x, h - y) < d;
}
const entry = (r: Rect) => ({
  minX: r.x,
  minY: r.y,
  maxX: r.x + r.w,
  maxY: r.y + r.h,
});
export class Index {
  tree = new RBush<ReturnType<typeof entry> & { s: Shape }>();
  private entries = new Map<string, ReturnType<typeof entry> & { s: Shape }>();
  build(shapes: Shape[]) {
    const rows = shapes.map((s) => ({ ...entry(bounds(s, true)), s }));
    this.entries = new Map(rows.map((r) => [r.s.id, r]));
    this.tree.clear().load(rows);
  }
  upsert(s: Shape) {
    const previous = this.entries.get(s.id);
    if (previous) this.tree.remove(previous);
    const next = { ...entry(bounds(s, true)), s };
    this.entries.set(s.id, next);
    this.tree.insert(next);
  }
  query(r: Rect) {
    return this.tree
      .search(entry(r))
      .map((a) => a.s)
      .sort((a, b) => a.z - b.z);
  }
  pick(p: Pt, t: number, locked = true) {
    return this.query(expand({ ...p, w: 0.01, h: 0.01 }, t))
      .reverse()
      .find((s) => (locked || !s.locked) && hit(s, p, t));
  }
}
export function pathShape(s: Shape, pts: Sample[]): Shape {
  let x = Infinity,
    y = x,
    X = -x,
    Y = -x;
  for (const [a, b] of pts) {
    x = Math.min(x, a);
    y = Math.min(y, b);
    X = Math.max(X, a);
    Y = Math.max(Y, b);
  }
  return {
    ...s,
    x,
    y,
    w: Math.max(0.01, X - x),
    h: Math.max(0.01, Y - y),
    rotation: 0,
    flipX: false,
    flipY: false,
    points: pts.map(([a, b, c]) => [a - x, b - y, c]),
  };
}
export function split(s: Shape, p: Pt, r: number) {
  if (!s.points || !isInk(s)) return [];
  const parts: Shape[] = [],
    q = local(s, p);
  let run: Sample[] = [];
  const flush = () => {
    if (run.length > 1) parts.push(pathShape({ ...s, id: uid() }, run));
    run = [];
  };
  let prev = s.points[0];
  for (const pt of s.points) {
    const [x, y, f] = pt,
      [a, b] = prev,
      n = Math.min(
        200,
        Math.max(
          1,
          Math.ceil(Math.hypot(x - a, y - b) / Math.max(0.2, r * 0.6)),
        ),
      );
    for (let i = 1; i <= n; i++) {
      const u = a + ((x - a) * i) / n,
        v = b + ((y - b) * i) / n;
      if (Math.hypot(q.x - u, q.y - v) < r) flush();
      else {
        const w = absolute(s, u, v);
        run.push([w.x, w.y, f]);
      }
    }
    prev = pt;
  }
  flush();
  return parts;
}
export function resize(s: Shape, from: Rect, to: Rect): Shape {
  const a = to.w / from.w,
    b = to.h / from.h;
  return {
    ...s,
    x: to.x + (s.x - from.x) * a,
    y: to.y + (s.y - from.y) * b,
    w: s.w * a,
    h: s.h * b,
    points: s.points?.map(([x, y, p]) => [x * a, y * b, p]),
  };
}
export function clones(shapes: Shape[], dx = 20, dy = 20) {
  const ids = new Map<string, string>();
  const remap = (i: string) => {
    if (!ids.has(i)) ids.set(i, uid());
    return ids.get(i)!;
  };
  shapes.forEach((s) => remap(s.id));
  return shapes.map((s) => ({
    ...s,
    id: remap(s.id),
    x: s.x + dx,
    y: s.y + dy,
    group: s.group && remap(s.group),
    start: s.start && ids.get(s.start),
    end: s.end && ids.get(s.end),
  }));
}
