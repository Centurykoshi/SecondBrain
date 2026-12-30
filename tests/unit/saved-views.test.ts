import { describe, it, expect } from "vitest";
import {
  cameraForView,
  mapToWorld,
  overviewLayout,
  parseSavedViews,
  MAP_WIDTH,
  MAP_HEIGHT,
} from "../../src/features/savedViews";
import { shape, defaults } from "../../src/editor/model";

describe("saved views", () => {
  it("reads missing preferences and rejects malformed data without migration", () => {
    expect(parseSavedViews(undefined)).toEqual([]);
    const r = {
      id: "view-1",
      name: "Opening",
      page: "page-1",
      x: 123,
      y: 456,
      zoom: 0.75,
    };
    expect(parseSavedViews([r])).toEqual([r]);
    expect(() => parseSavedViews([r, r])).toThrow();
    expect(() => parseSavedViews([{ ...r, zoom: 0 }])).toThrow();
    expect(parseSavedViews([{ ...r, zoom: 64 }])[0].zoom).toBe(64);
    expect(() => parseSavedViews([{ ...r, zoom: 65 }])).toThrow();
    expect(() => parseSavedViews([{ ...r, x: Infinity }])).toThrow();
  });
  it("pins world center independent of screen dimensions", () => {
    const view = { x: 2300, y: 410, zoom: 1.5 };
    for (const [w, h] of [
      [1366, 768],
      [390, 800],
    ]) {
      const cam = cameraForView(view, w, h);
      expect((w / 2 - cam.x) / cam.zoom).toBeCloseTo(view.x);
      expect((h / 2 - cam.y) / cam.zoom).toBeCloseTo(view.y);
    }
  });
  it("projects an overview including negative coordinates and caps drawn marks", () => {
    const shapes = Array.from({ length: 2001 }, (_, i) =>
      shape("rectangle", { x: i * 10 - 1000, y: i, w: 10, h: 10 }, defaults),
    );
    const map = overviewLayout(shapes, { x: -300, y: 100, w: 200, h: 200 });
    expect(map.count).toBe(shapes.length);
    expect(map.marks.length).toBeLessThanOrEqual(800);
    const point = mapToWorld(map, MAP_WIDTH / 2, MAP_HEIGHT / 2);
    expect(point.x).toBeCloseTo(map.x + map.w / 2);
    expect(point.y).toBeCloseTo(map.y + map.h / 2);
  });
});
