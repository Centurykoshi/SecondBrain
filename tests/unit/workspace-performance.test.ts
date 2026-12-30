import { expect, it, vi } from "vitest";
import { View } from "../../src/editor/View";
import { shape, uid } from "../../src/editor/model";
import { resolve, readBindings } from "../../src/editor/shortcuts";
import { bitmapBudget } from "../../src/features/cache";
import { findWorkspace } from "../../src/features/workspaceSearch";

function workspace() {
  const v = new View();
  v.ready = true;
  v.w = 1200;
  v.h = 800;
  v.repo = { volatile: false } as View["repo"];
  v.schedule = vi.fn();
  v.ui.setState({ popup: "paperTrail" });
  v.board.paperTrail = Array.from({ length: 4 }, (_, i) => ({
    id: uid(),
    kind: "note",
    title: "Idea " + i,
    note: "",
    created: i,
  }));
  return v;
}

it("places the grid as one undoable edit", async () => {
  const v = workspace();
  expect(await v.placeTrailGrid(v.trail.map((item) => item.id))).toBe(true);
  expect(v.shapes).toHaveLength(4);
  expect(new Set(v.shapes.map((r) => r.x)).size).toBe(2);
  v.undo();
  expect(v.shapes).toHaveLength(0);
  expect(v.trail).toHaveLength(4);
});
it("abandons placement if the tray closes during preparation", async () => {
  const v = workspace();
  const pending = v.placeTrailGrid(v.trail.map((item) => item.id));
  v.ui.setState({ popup: "" });
  expect(await pending).toBe(false);
  expect(v.shapes).toHaveLength(0);
});
it("lowers cache limits on smaller devices", () => {
  expect([2, 4, 8].map((n) => bitmapBudget(n) / 1024 / 1024)).toEqual([
    48, 96, 128,
  ]);
});
it("keeps temporary erasing separate from permanent erasing", () => {
  expect(resolve({}, "E")?.[0]).toBe("eraser");
  expect(resolve({}, "Shift+E")?.[0]).toBe("holdErase");
  expect(resolve({}, "Shift+F")?.[0]).toBe("focusMode");
});
it("finds a text object among 10,000 shapes and indexes 500 image bounds", async () => {
  const v = workspace();
  v.repo.volatile = true;
  const rows = Array.from({ length: 10000 }, (_, i) => {
    const row = shape(
      i < 500 ? "image" : "text",
      { x: i * 120, y: 0, w: 100, h: 100 },
      v.prefs.style,
    );
    if (i < 500) row.asset = uid();
    else row.text = "reference " + i;
    return row;
  });
  v.board.pages[0].shapes = rows;
  v.index.build(rows);
  expect(v.index.query({ x: 0, y: 0, w: 59950, h: 100 })).toHaveLength(500);
  const start = performance.now();
  const result = await findWorkspace(v.repo, v.board, "9999");
  console.log("In-memory search ms", performance.now() - start);
  expect(result.results.some((r) => r.shape === rows[9999].id)).toBe(true);
});
it("keeps custom and legacy Ctrl+K bindings", () => {
  expect(resolve({}, "Mod+K")?.[0]).toBe("palette");
  expect(resolve(readBindings('{"draw":"Mod+K"}'), "Mod+K")?.[0]).toBe("draw");
  expect(resolve(readBindings('{"draw":"Mod+F"}'), "Mod+K")?.[0]).toBe(
    "searchAll",
  );
});
