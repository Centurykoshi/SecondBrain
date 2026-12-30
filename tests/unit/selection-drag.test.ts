import { it, expect, vi } from "vitest";
import { Editor } from "../../src/editor/Editor";
import { shape } from "../../src/editor/model";
import { pathShape } from "../../src/editor/geometry";

function sketch() {
  const e = new Editor();
  e.top = {
    style: {},
    focus: vi.fn(),
    setPointerCapture: vi.fn(),
  } as unknown as HTMLCanvasElement;
  e.ready = true;
  e.repo = { volatile: false } as Editor["repo"];
  e.schedule = vi.fn();
  e.prefs.snap = false;
  const pen = () => shape("draw", { x: 0, y: 0, w: 1, h: 1 }, e.prefs.style);
  const a = pathShape(pen(), [
    [30, 40, 0.5],
    [300, 40, 0.5],
    [300, 200, 0.5],
  ]);
  const b = pathShape(pen(), [
    [30, 190, 0.5],
    [80, 190, 0.5],
  ]);
  e.add([a, b]);
  const at = (x: number, y: number, shiftKey = false) =>
    ({
      clientX: x,
      clientY: y,
      pointerId: 1,
      button: 0,
      shiftKey,
      preventDefault: vi.fn(),
    }) as unknown as PointerEvent;
  return { e, a, b, at };
}
it("moves the whole marquee from whitespace and keeps it selected after release and undo", () => {
  const { e, at } = sketch();
  e.select([]);
  e.down(at(0, 0));
  e.move(at(350, 230));
  e.up(at(350, 230));
  expect(e.ids.size).toBe(2);
  e.move(at(150, 100));
  expect(e.top.style.cursor).toBe("move");
  e.down(at(150, 100));
  expect(e.ids.size).toBe(2);
  e.move(at(210, 130));
  e.up(at(210, 130));
  expect(e.selected.map((s) => [s.x, s.y])).toEqual([
    [90, 70],
    [90, 220],
  ]);
  e.undo();
  expect(e.selected.map((s) => [s.x, s.y])).toEqual([
    [30, 40],
    [30, 190],
  ]);
});
it("keeps a single open stroke selected after a tap inside, clears outside", () => {
  const { e, a, at } = sketch();
  e.select([a.id]);
  e.down(at(150, 100));
  e.up(at(150, 100));
  expect(e.ids.has(a.id)).toBe(true);
  e.down(at(400, 300));
  e.up(at(400, 300));
  expect(e.ids.size).toBe(0);
});
it("preserves resize, rotation and shift selection", () => {
  const { e, at } = sketch();
  e.down(at(30, 40));
  expect(e.gesture?.mode).toBe("scale");
  e.up(at(30, 40));
  e.down(at(165, 16));
  expect(e.gesture?.mode).toBe("rotate");
  e.up(at(165, 16));
  e.down(at(55, 190, true));
  e.up(at(55, 190, true));
  expect(e.ids.size).toBe(1);
});
it("drags across an unselected object without grabbing it, but allows a click to select it", () => {
  const { e, at } = sketch();
  const other = shape(
    "rectangle",
    { x: 120, y: 80, w: 80, h: 80 },
    { ...e.prefs.style, fill: "Solid" },
  );
  const selected = [...e.ids];
  e.add([other], false);
  e.select(selected);
  e.down(at(150, 100));
  e.move(at(160, 110));
  e.up(at(160, 110));
  expect(e.ids.size).toBe(2);
  expect(e.byId.get(other.id)?.x).toBe(120);
  e.down(at(150, 100));
  e.up(at(150, 100));
  expect([...e.ids]).toEqual([other.id]);
});
it("honors locked strokes and cancels without moving anything", () => {
  const { e, b, at } = sketch();
  e.replace([{ ...b, locked: true }]);
  e.down(at(150, 100));
  e.move(at(180, 130));
  expect(e.transient.length).toBe(1);
  e.cancel();
  expect(e.ids.size).toBe(2);
  expect(e.shapes[0].x).toBe(30);
});
it("respects zoom, camera offset and the sidebar during a drag", () => {
  const { e, at } = sketch();
  e.left = 200;
  e.cameras[e.pid] = { version: 1, x: 20, y: 40, zoom: 2 };
  e.down(at(520, 240));
  e.move(at(560, 260));
  e.up(at(560, 260));
  expect(e.selected.map((s) => [s.x, s.y])).toEqual([
    [50, 50],
    [50, 200],
  ]);
});
