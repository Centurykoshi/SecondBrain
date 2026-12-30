export type Swatch = { hex: string; share: number };
type Point = [number, number, number];
export function hex(r: number, g: number, b: number) {
  return (
    "#" +
    [r, g, b]
      .map((n) => Math.round(n).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}
const linear = Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
function lab(rgb: Point): Point {
  const [r, g, b] = rgb.map((c) => linear[c]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const dist = (a: Point, b: Point) =>
  (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
// Deterministic OKLab clustering. Use the closest real sample for each chip.
export function extract(pixels: Uint8ClampedArray, count: number): Swatch[] {
  const bins = new Map<
    number,
    { rgb: Point; p: Point; weight: number; near: number; group: number }
  >();
  let total = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (!a) continue;
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2],
      k = (r << 16) | (g << 8) | b;
    total += a;
    const old = bins.get(k);
    if (old) old.weight += a;
    else {
      const rgb: Point = [r, g, b];
      bins.set(k, { rgb, p: lab(rgb), weight: a, near: Infinity, group: -1 });
    }
  }
  const pts = [...bins.values()].sort((a, b) => b.weight - a.weight);
  if (!pts.length) return [];
  const centers = [pts[0].p];
  while (centers.length < Math.min(count, pts.length)) {
    let best = 0,
      next: Point | undefined;
    for (const t of pts) {
      t.near = Math.min(t.near, dist(t.p, centers[centers.length - 1]));
      const score = t.near * Math.sqrt(t.weight);
      if (t.near > 0.0001 && score > best) {
        next = t.p;
        best = score;
      }
    }
    if (!next) break;
    centers.push(next);
  }
  for (let step = 0; step < 10; step++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    let changed = false;
    for (const t of pts) {
      let d = Infinity,
        id = 0;
      for (let j = 0; j < centers.length; j++) {
        const v = dist(centers[j], t.p);
        if (v < d) {
          d = v;
          id = j;
        }
      }
      if (id !== t.group) changed = true;
      t.group = id;
      const row = sums[id];
      row[3] += t.weight;
      for (let j = 0; j < 3; j++) row[j] += t.p[j] * t.weight;
    }
    if (!changed) break;
    sums.forEach(([l, a, b, w], j) => {
      if (w) centers[j] = [l / w, a / w, b / w];
    });
  }
  const out = centers.map(() => ({ hex: "", share: 0, d: Infinity }));
  for (const t of pts) {
    const row = out[t.group];
    row.share += t.weight;
    const d = dist(t.p, centers[t.group]);
    if (d < row.d) {
      row.hex = hex(...t.rgb);
      row.d = d;
    }
  }
  return out
    .filter((x) => x.share)
    .sort((a, b) => b.share - a.share)
    .map(({ hex, share }) => ({ hex, share: share / total }));
}
