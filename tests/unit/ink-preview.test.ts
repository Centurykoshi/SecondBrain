import { expect, test } from "vitest";
import { previewSamples } from "../../src/editor/inkPreview";
import type { Sample } from "../../src/editor/model";
import { defaults, shape } from "../../src/editor/model";
import { pathShape } from "../../src/editor/geometry";
import { Editor } from "../../src/editor/Editor";

test("normal strokes retain raw samples, long preview is bounded and keeps endpoints/pressure spike", () => {
  const raw: Sample[] = Array.from({ length: 25001 }, (_, i) => [
    i * 0.3,
    0,
    0.5,
  ]);
  raw[105] = [31.5, -30, 0.93];
  raw[178] = [53.4, 0, 0.02];
  const before = JSON.stringify(raw);
  const preview = previewSamples(raw, 1);
  expect(preview.length).toBeLessThanOrEqual(4096);
  expect(preview[0]).toBe(raw[0]);
  expect(preview.at(-1)).toBe(raw.at(-1));
  expect(preview.includes(raw[105])).toBe(true);
  expect(preview.includes(raw[178])).toBe(true);
  expect(JSON.stringify(raw)).toBe(before);
  const short = raw.slice(0, 50);
  expect(previewSamples(short, 1)).toBe(short);
});

test("pointerup before the next frame commits all raw pressure samples, not bounded preview", () => {
  const e = new Editor();
  const seed = shape("draw", { x: 0, y: 0, w: 1, h: 1 }, defaults);
  const raw: Sample[] = Array.from({ length: 6000 }, (_, i) => [
    i * 0.2,
    Math.sin(i * 0.015) * 12,
    (i % 100) / 100,
  ]);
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
    erased: new Map(),
    shift: false,
  };
  // Deliberately stale, simplified display preview.
  e.transient = [pathShape(seed, previewSamples(raw, 1))];
  e.up({ pointerId: 8 } as PointerEvent);
  expect(e.shapes).toHaveLength(1);
  expect(e.shapes[0].points).toEqual(pathShape(seed, raw).points);
  expect(e.shapes[0].points).toHaveLength(raw.length);
  e.undo();
  expect(e.shapes).toHaveLength(0);
  e.undo(true);
  expect(e.shapes[0].points).toHaveLength(raw.length);
});
