import type { Sample } from "./model";

// Keep normal-size strokes verbatim. For exceptionally long gestures, cap
// transient geometry while keeping endpoints and important corners/pressure.
// This is preview-only: the editor commits the complete raw sample sequence.
export function previewSamples(
  samples: Sample[],
  zoom: number,
  limit = 4096,
): Sample[] {
  if (samples.length <= limit) return samples;
  const out = [samples[0]];
  const stride = Math.ceil(
    (samples.length - 1) / Math.max(1, Math.floor((limit - 1) / 2)),
  );
  for (let start = 0; start < samples.length - 1; start += stride) {
    const end = Math.min(samples.length - 1, start + stride);
    const [ax, ay, ap] = samples[start],
      [bx, by, bp] = samples[end];
    const dx = bx - ax,
      dy = by - ay,
      l2 = dx * dx + dy * dy;
    let best = 1,
      picked: Sample | undefined;
    for (let i = start + 1; i < end; i++) {
      const s = samples[i];
      const fraction = l2
        ? Math.max(0, Math.min(1, ((s[0] - ax) * dx + (s[1] - ay) * dy) / l2))
        : 0;
      const ex = s[0] - ax - fraction * dx,
        ey = s[1] - ay - fraction * dy;
      const pressure = ap + ((bp - ap) * (i - start)) / (end - start);
      // Compare subpixel screen deviation and pressure independently.
      const score = Math.max(
        ((ex * ex + ey * ey) * zoom * zoom) / 0.1225,
        Math.abs(s[2] - pressure) / 0.035,
      );
      if (score > best) {
        best = score;
        picked = s;
      }
    }
    if (picked) out.push(picked);
    out.push(samples[end]);
  }
  return out;
}
