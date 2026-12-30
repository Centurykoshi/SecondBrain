import type { Photo } from "./model";
import { clamp } from "./numbers";

export function railBounds(w: number, h: number, p: Photo) {
  const width = Math.min(w * 0.94, w * 0.48 * p.size);
  const height = Math.min(width * 0.128, Math.min(w, h) * p.size * 0.062);
  const x = clamp(
    w * { Left: 0.16, Center: 0.5, Right: 0.84 }[p.place] - width / 2,
    w * 0.03,
    w * 0.97 - width,
  );
  return { x, y: -height * 0.44, w: width, h: height };
}

// The drawing uses a 100-unit jaw, with the paper edge running through y = 0.
export function binderBounds(w: number, h: number, p: Photo) {
  const width = Math.min(w * 0.88, Math.min(w * 0.216, h * 0.29) * p.size);
  const mid = clamp(
    w * { Left: 0.16, Center: 0.5, Right: 0.84 }[p.place],
    w * 0.03 + width / 2,
    w * 0.97 - width / 2,
  );
  return { mid, width, top: -0.64 * width, bottom: 0.55 * width };
}

// The visible attachment is a wide strip of warm masking tape, centered on
// the paper edge. Legacy clip values stay in the archive schema unchanged.
export function tapeBounds(w: number, h: number, p: Photo) {
  const m = Math.min(w, h);
  const width = Math.min(w * 0.27 * p.size, m * 0.9 * p.size, w * 0.8);
  const height = Math.min(width * 0.24, m * 0.1 * p.size);
  return { mid: w / 2, y: -height * 0.04, width, height, angle: -Math.PI / 45 };
}
