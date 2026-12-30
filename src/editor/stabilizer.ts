import type { Sample } from "./model";

export function stabilizationLevel(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : 0;
}

export function stabilizationLabel(value: unknown) {
  const percent = Math.round(stabilizationLevel(value) * 100);
  return percent === 0
    ? "Off"
    : `${percent}% · ${percent <= 33 ? "Light" : percent <= 66 ? "Medium" : "Strong"}`;
}

const alpha = (dt: number, cutoff: number) =>
  -Math.expm1(-2 * Math.PI * cutoff * dt);

/** Causal, screen-distance-aware input stabilizer for a single new stroke.
 * A smoothed directional velocity increases response at drawing speed, while
 * slow jitter is damped. Every sample keeps its original pressure. The input
 * stream remains untouched; only this opt-in gesture's path is adjusted.
 */
export class StrokeStabilizer {
  readonly points: Sample[];
  readonly strength: number;
  private readonly zoom: number;
  private lastRaw: Sample;
  private lastTime: number;
  private vx = 0;
  private vy = 0;

  constructor(
    first: Sample,
    strength: number,
    zoom: number,
    timestamp?: number,
  ) {
    this.strength = stabilizationLevel(strength);
    this.zoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    this.lastRaw = first;
    this.lastTime =
      typeof timestamp === "number" && Number.isFinite(timestamp)
        ? timestamp
        : NaN;
    this.points = [first];
  }

  push(raw: Sample, timestamp?: number) {
    if (!this.strength) {
      this.points.push(raw);
      this.lastRaw = raw;
      return raw;
    }
    // Coalesced input normally has monotonic event timestamps. Some browsers
    // or synthetic input omit/repeat them; use a stable bounded fallback.
    const valid = typeof timestamp === "number" && Number.isFinite(timestamp);
    const elapsed =
      valid && Number.isFinite(this.lastTime) && timestamp > this.lastTime
        ? (timestamp - this.lastTime) / 1000
        : 1 / 120;
    const dt = Math.max(1 / 240, Math.min(0.05, elapsed));
    if (valid && (!Number.isFinite(this.lastTime) || timestamp > this.lastTime))
      this.lastTime = timestamp;
    const dx = raw[0] - this.lastRaw[0],
      dy = raw[1] - this.lastRaw[1];
    const velocityAlpha = alpha(dt, 3.5);
    this.vx += velocityAlpha * ((dx * this.zoom) / dt - this.vx);
    this.vy += velocityAlpha * ((dy * this.zoom) / dt - this.vy);
    const speed = Math.hypot(this.vx, this.vy),
      baseCutoff = 1 / (2 * Math.PI * (0.008 + 0.052 * this.strength)),
      response = alpha(dt, Math.min(48, baseCutoff + speed * 0.025));
    const previous = this.points[this.points.length - 1];
    let x = previous[0] + response * (raw[0] - previous[0]),
      y = previous[1] + response * (raw[1] - previous[1]);
    // Bound spatial trailing distance in screen pixels, independent of zoom.
    // Deliberate rapid turns stay close to the actual pointer.
    const lag = Math.hypot(raw[0] - x, raw[1] - y) * this.zoom,
      limit = 2 + 12 * this.strength;
    if (lag > limit) {
      const ratio = limit / lag;
      x = raw[0] - (raw[0] - x) * ratio;
      y = raw[1] - (raw[1] - y) * ratio;
    }
    const point: Sample = [x, y, raw[2]];
    this.points.push(point);
    this.lastRaw = raw;
    return point;
  }

  finish(raw: readonly Sample[]): Sample[] {
    const n = this.points.length;
    if (!this.strength || n < 2) return this.points;
    const last = this.points[n - 1],
      dx = this.lastRaw[0] - last[0],
      dy = this.lastRaw[1] - last[1];
    if (!dx && !dy) return this.points;
    // Catch up to the last collected input on release, without changing the
    // start, pressure, count or earlier path. Ease only a short terminal tail.
    let start = n - 1,
      traveled = 0;
    while (
      start > 0 &&
      n - 1 - start < 12 &&
      traveled < 16 + 8 * this.strength
    ) {
      const a = this.points[start],
        b = this.points[start - 1];
      traveled += Math.hypot(a[0] - b[0], a[1] - b[1]) * this.zoom;
      start--;
    }
    const out = this.points.slice();
    for (let i = start + 1; i < n - 1; i++) {
      const u = (i - start) / (n - 1 - start),
        ease = u * u * (3 - 2 * u),
        p = out[i];
      let x = p[0] + dx * ease,
        y = p[1] + dy * ease;
      // Do not let release catch-up bend earlier tail points farther from
      // their collected input than the live stabilization lag bound.
      const source = raw.length === n ? raw[i] : undefined;
      if (source) {
        const lag = Math.hypot(source[0] - x, source[1] - y) * this.zoom,
          limit = 2 + 12 * this.strength;
        if (lag > limit) {
          const ratio = limit / lag;
          x = source[0] - (source[0] - x) * ratio;
          y = source[1] - (source[1] - y) * ratio;
        }
      }
      out[i] = [x, y, p[2]];
    }
    out[n - 1] = this.lastRaw;
    return out;
  }
}
