import { isInk, type Page, type Portal, isText } from "../editor/model";
import { bounds, union, clamp } from "../editor/geometry";

/** A bounded, vector-only preview of the target layout. Never reads or copies an image blob. */
export function portalPreview(page: Page): Portal["preview"] {
  const shapes = page.shapes;
  if (!shapes.length) return [];
  const all = union(shapes.map((s) => bounds(s)));
  const scale = Math.max(all.w, all.h, 0.001);
  // Keep the aspect of the original layout, centered in a normalized square.
  const dx = (1 - all.w / scale) / 2,
    dy = (1 - all.h / scale) / 2;
  const step = Math.max(1, Math.ceil(shapes.length / 24));
  return shapes
    .filter((_, index) => index % step === 0)
    .slice(0, 24)
    .map((s) => {
      const r = bounds(s),
        x = clamp(dx + (r.x - all.x) / scale, 0, 1),
        y = clamp(dy + (r.y - all.y) / scale, 0, 1);
      const kind = s.photo
        ? ("image" as const)
        : isText(s)
          ? ("note" as const)
          : isInk(s)
            ? ("ink" as const)
            : ("shape" as const);
      return {
        x,
        y,
        w: clamp(r.w / scale, 0, 1 - x),
        h: clamp(r.h / scale, 0, 1 - y),
        color:
          kind === "image"
            ? "#a8b9b0"
            : kind === "note"
              ? s.kind === "note"
                ? s.paper
                : "#c2bdb1"
              : s.color,
        kind,
      };
    });
}
