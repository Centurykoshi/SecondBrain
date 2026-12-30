import { expect, test } from "vitest";
import {
  StrokeStabilizer,
  stabilizationLabel,
  stabilizationLevel,
} from "../../src/editor/stabilizer";
import { defaults, settings, shape, type Sample } from "../../src/editor/model";
import { pathShape } from "../../src/editor/geometry";
import { previewSamples } from "../../src/editor/inkPreview";
import { Editor } from "../../src/editor/Editor";

function filter(
  raw: Sample[],
  level: number,
  zoom = 1,
  timestamps?: (number | undefined)[],
) {
  const s = new StrokeStabilizer(
    raw[0],
    level,
    zoom,
    timestamps ? timestamps[0] : 0,
  );
  for (let i = 1; i < raw.length; i++)
    s.push(raw[i], timestamps ? timestamps[i] : (i * 1000) / 120);
  return { live: s.points, final: s.finish(raw), s };
}
const jitter = Array.from({ length: 360 }, (_, i): Sample => [
  i * 0.6,
  i % 2 ? 2 : -2,
  (i % 101) / 100,
]);
const rms = (p: Sample[]) =>
  Math.sqrt(
    p.slice(20, -20).reduce((sum, s) => sum + s[1] ** 2, 0) / (p.length - 40),
  );
const lag = (raw: Sample[], filtered: Sample[], zoom = 1) =>
  Math.max(
    ...raw.map(
      (p, i) => Math.hypot(p[0] - filtered[i][0], p[1] - filtered[i][1]) * zoom,
    ),
  );

test("Off is the existing default, missing or invalid legacy prefs resolve Off, and raw samples are untouched", () => {
  expect(settings().stabilization).toBe(0);
  for (const v of [undefined, null, NaN, Infinity, -1, "1"]) {
    expect(stabilizationLevel(v)).toBe(0);
    expect(stabilizationLabel(v)).toBe("Off");
  }
  expect(stabilizationLevel(2)).toBe(1);
  expect(stabilizationLabel(0.25)).toBe("25% · Light");
  expect(stabilizationLabel(0.5)).toBe("50% · Medium");
  expect(stabilizationLabel(1)).toBe("100% · Strong");
  const before = JSON.stringify(jitter),
    result = filter(jitter, 0);
  expect(result.final).toEqual(jitter);
  expect(result.live).toEqual(jitter);
  expect(JSON.stringify(jitter)).toBe(before);
});

test("adjustable stabilization progressively damps slow jitter while preserving pressure, sample count, endpoints and lag budget", () => {
  const before = JSON.stringify(jitter);
  let previous = rms(jitter);
  for (const level of [0.25, 0.5, 1]) {
    const { live, final } = filter(jitter, level);
    const error = rms(final);
    expect(error).toBeLessThan(previous);
    previous = error;
    expect(final.length).toBe(jitter.length);
    expect(final.map((p) => p[2])).toEqual(jitter.map((p) => p[2]));
    expect(final[0]).toEqual(jitter[0]);
    expect(final.at(-1)).toEqual(jitter.at(-1));
    expect(lag(jitter, live)).toBeLessThanOrEqual(2 + 12 * level + 1e-7);
    expect(lag(jitter, final)).toBeLessThanOrEqual(2 + 12 * level + 1e-7);
  }
  expect(previous).toBeLessThan(rms(jitter) * 0.4);
  expect(JSON.stringify(jitter)).toBe(before);
});

test("stationary jitter and a fast purposeful corner preserve bounded screen-distance at multiple zooms", () => {
  const stationary = Array.from({ length: 120 }, (_, i): Sample => [
    0,
    i % 2 ? 1.5 : -1.5,
    0.5,
  ]);
  expect(rms(filter(stationary, 1).final)).toBeLessThan(rms(stationary) * 0.4);
  const corner = [
    ...Array.from({ length: 45 }, (_, i): Sample => [i * 7, 0, 0.1 + i * 0.01]),
    ...Array.from({ length: 40 }, (_, i): Sample => [308, (i + 1) * 7, 0.6]),
  ];
  const baseline = filter(corner, 1).final;
  for (const zoom of [0.5, 2, 4]) {
    const world = corner.map(([x, y, p]): Sample => [x / zoom, y / zoom, p]);
    const { live, final } = filter(world, 1, zoom);
    expect(lag(world, live, zoom)).toBeLessThanOrEqual(14 + 1e-7);
    expect(lag(world, final, zoom)).toBeLessThanOrEqual(14 + 1e-7);
    final.forEach((s, i) => {
      expect(s[0] * zoom).toBeCloseTo(baseline[i][0], 8);
      expect(s[1] * zoom).toBeCloseTo(baseline[i][1], 8);
      expect(s[2]).toBe(world[i][2]);
    });
    expect(final[0]).toEqual(world[0]);
    expect(final.at(-1)).toEqual(world.at(-1));
  }
});

test("missing, repeated and non-monotonic coalesced timestamps remain finite and release is exact", () => {
  const raw = jitter.slice(0, 48),
    times = raw.map((_, i) =>
      i % 4 === 0 ? undefined : i % 4 === 1 ? 0 : i % 4 === 2 ? NaN : -i,
    );
  const { live, final } = filter(raw, 0.8, 1, times);
  expect(live.flat().every(Number.isFinite)).toBe(true);
  expect(final.flat().every(Number.isFinite)).toBe(true);
  expect(final.map((p) => p[2])).toEqual(raw.map((p) => p[2]));
  expect(final.at(-1)).toEqual(raw.at(-1));
  expect(lag(raw, final)).toBeLessThanOrEqual(11.6 + 1e-7);
});

test("opt-in pointerup commits every adjusted sample and exact pressure, never preview; older shapes and undo/redo stay intact", () => {
  const e = new Editor(),
    seed = shape("draw", { x: 0, y: 0, w: 1, h: 1 }, defaults);
  const old = pathShape(
    shape("draw", { x: 0, y: 0, w: 1, h: 1 }, defaults),
    jitter.slice(0, 30),
  );
  e.add([old], false);
  const oldShape = structuredClone(e.shapes[0]);
  e.pref({ stabilization: 1 });
  expect(e.shapes[0]).toEqual(oldShape);
  const raw: Array<Sample> = Array.from({ length: 6000 }, (_, i) => [
    i * 0.1,
    Math.sin(i * 0.015) * 12,
    (i % 100) / 100,
  ]);
  const filtered = filter(raw, 1),
    expected = pathShape(seed, filtered.final);
  e.gesture = {
    id: 8,
    mode: "draw",
    p: { x: 0, y: 0 },
    start: { x: 0, y: 0 },
    cam: { version: 1, zoom: 1, x: 0, y: 0 },
    ids: new Set(),
    handle: -1,
    rows: [],
    samples: raw,
    seed,
    stabilizer: filtered.s,
    erased: new Map(),
    shift: false,
  };
  e.transient = [pathShape(seed, previewSamples(filtered.live, 1))];
  e.up({ pointerId: 8 } as PointerEvent);
  expect(e.shapes).toHaveLength(2);
  expect(e.shapes[0]).toEqual(oldShape);
  expect(e.shapes[1].points).toEqual(expected.points);
  expect(e.shapes[1].points).toHaveLength(raw.length);
  expect(e.shapes[1].points?.map((p) => p[2])).toEqual(raw.map((p) => p[2]));
  const committed = structuredClone(e.shapes[1]);
  e.undo();
  expect(e.shapes).toEqual([oldShape]);
  e.undo(true);
  expect(e.shapes[1]).toEqual(committed);
});
