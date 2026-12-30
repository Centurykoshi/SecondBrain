import type { Photo, Shape } from "./model";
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

// Existing saved inset values retain the precise image (and crop) placement.
// The inset is transparent now, not a white border. New photos have no inset.
export function photoInnerBounds(w: number, h: number, p: Pick<Photo, "border">) {
  const m = Math.min(w, h);
  const edge = Math.min(m * p.border, m * 0.49);
  return { x: edge, y: edge, w: w - edge * 2, h: h - edge * 2 };
}

// The visible attachment follows the actual photo edge, not the old frame.
export function tapeBounds(w: number, h: number, p: Pick<Photo, "border" | "size">) {
  const image = photoInnerBounds(w, h, p);
  const m = Math.min(image.w, image.h);
  const width = Math.min(image.w * 0.27 * p.size, m * 0.9 * p.size, image.w * 0.8);
  const height = Math.min(width * 0.24, m * 0.1 * p.size);
  return { mid: w / 2, y: image.y - height * 0.04, width, height, angle: -Math.PI / 45 };
}

export function attachment(s: Shape) {
  if (s.photo) return s.photo.clip === "None" ? undefined : s.photo;
  if (s.kind === "note" && !s.portal && s.noteTape?.enabled)
    return { size: s.noteTape.size, border: 0 };
}
