import { expect, test } from "vitest";
import { Document } from "../../src/editor/Document";
import { Index, pathShape } from "../../src/editor/geometry";
import { defaults, natural, shape, type Shape } from "../../src/editor/model";

const object = (id: string, x: number, y: number, w = 30, h = 20): Shape => ({
  ...shape("rectangle", { x, y, w, h }, defaults),
  id,
});
const arrow = (id: string, start?: string, end?: string): Shape =>
  pathShape({ ...object(id, 0, 0), kind: "arrow", start, end }, [
    [5, 7, 0.5],
    [80, 55, 0.5],
  ]);
const fullReplace = (d: Document, rows: Shape[], merge = "") => {
  const changed = new Map(rows.map((s) => [s.id, s]));
  d.setShapes(
    d.shapes.map((s) => changed.get(s.id) || s),
    undefined,
    merge,
  );
};
const fullAdd = (d: Document, rows: Shape[], select = true) =>
  d.setShapes([...d.shapes, ...rows], select ? rows.map((s) => s.id) : []);

function verify(d: Document, ref: Document) {
  expect(d.shapes).toEqual(ref.shapes);
  expect([...d.ids]).toEqual([...ref.ids]);
  expect(d.selected).toEqual(ref.selected);
  const expected = new Index();
  expected.build(ref.shapes);
  expect(d.index.tree.all()).toHaveLength(ref.shapes.length);
  for (const point of [
    { x: 0, y: 0 },
    { x: 50, y: 25 },
    { x: 80, y: 70 },
    { x: -55, y: 20 },
    { x: 120, y: -15 },
  ]) {
    expect(d.index.query({ ...point, w: 140, h: 120 })).toEqual(
      expected.query({ ...point, w: 140, h: 120 }),
    );
    expect(d.index.pick(point, 3)).toEqual(expected.pick(point, 3));
  }
  for (const s of d.shapes) expect(d.byId.get(s.id)).toBe(s);
}
test("incremental append and edit exactly match the full pass, including bound arrows", () => {
  const d = new Document(),
    ref = new Document();
  const rows = [
    object("a", 0, 0),
    object("b", 50, 25),
    object("c", -55, 20),
    {
      ...object("photo", 80, 70, 93, 68),
      kind: "image" as const,
      asset: "asset",
      photo: { ...natural },
      rotation: 0.3,
    },
    arrow("ab", "a", "b"),
    arrow("ac", "a", "c"),
    arrow("half", "b"),
  ];
  d.add(rows);
  fullAdd(ref, rows);
  verify(d, ref);
  const untouched = d.byId.get("photo")!;
  const old = d.shapes,
    saved = JSON.stringify(old);
  const moves = [
    { ...d.byId.get("a")!, x: 120, y: -15, rotation: 0.75 },
    { ...d.byId.get("b")!, w: 80, locked: true },
    { ...d.byId.get("ab")!, end: "photo" },
  ];
  d.replace(moves);
  fullReplace(ref, moves);
  verify(d, ref);
  expect(d.byId.get("photo")).toBe(untouched);
  expect(JSON.stringify(old)).toBe(saved);
  const appended = [object("new", 140, 40), arrow("newarrow", "new", "c")];
  d.add(appended, false);
  fullAdd(ref, appended, false);
  verify(d, ref);
  const movePhoto = [
    { ...d.byId.get("photo")!, x: -220, y: 17, rotation: 0.9 },
  ];
  d.replace(movePhoto);
  fullReplace(ref, movePhoto);
  verify(d, ref);
  d.select(["a", "new"]);
  ref.select(["a", "new"]);
  d.action("Front");
  ref.action("Front");
  verify(d, ref);
  d.remove();
  ref.remove();
  verify(d, ref);
  for (let i = 0; i < 4; i++) {
    d.undo();
    ref.undo();
    verify(d, ref);
  }
  for (let i = 0; i < 4; i++) {
    d.undo(true);
    ref.undo(true);
    verify(d, ref);
  }
});
test("full-pass fallback handles legacy z ordering and arrow-to-arrow bindings", () => {
  const d = new Document(),
    ref = new Document();
  const legacy = [
    object("a", 0, 0),
    object("b", 60, 30),
    arrow("ab", "a", "b"),
    arrow("chain", "ab", "b"),
  ].map((s, i) => ({ ...s, z: 10 + i }));
  for (const doc of [d, ref]) {
    doc.page.shapes = structuredClone(legacy);
    doc.rebuild();
  }
  const edit = [{ ...d.byId.get("a")!, x: 17, y: -20, rotation: 0.3 }];
  d.replace(edit);
  fullReplace(ref, edit);
  verify(d, ref);
  const appended = [arrow("new", "chain", "a")];
  d.add(appended);
  fullAdd(ref, appended);
  verify(d, ref);
});
test("merged edits retain original snapshot and rebuild on undo/redo", () => {
  const d = new Document(),
    ref = new Document();
  const rows = [object("a", 0, 0), object("b", 60, 30), arrow("ab", "a", "b")];
  d.add(rows);
  fullAdd(ref, rows);
  for (let i = 0; i < 5; i++) {
    const moved = [{ ...d.byId.get("a")!, x: i * 20 }];
    d.replace(moved, "x:a");
    fullReplace(ref, moved, "x:a");
    verify(d, ref);
  }
  expect(d.past.length).toBe(ref.past.length);
  d.undo();
  ref.undo();
  verify(d, ref);
  d.undo(true);
  ref.undo(true);
  verify(d, ref);
});
test("legacy single-point bound arrow still loads without evaluating a missing endpoint", () => {
  const d = new Document();
  const broken = {
    ...arrow("legacy", "a"),
    points: [[2, 3, 0.5]] as [number, number, number][],
    z: 1,
  };
  d.page.shapes = [{ ...object("a", 20, 0), z: 0 }, broken];
  expect(() => d.rebuild()).not.toThrow();
  expect(d.byId.get("legacy")).toBe(broken);
  expect(d.index.tree.all()).toHaveLength(2);
});
test("locked overlap picking and explicit page switches retain exact index", () => {
  const d = new Document(),
    ref = new Document();
  const rows = [
    object("bottom", 0, 0),
    { ...object("locked", 0, 0), locked: true },
  ];
  d.add(rows);
  fullAdd(ref, rows);
  verify(d, ref);
  expect(d.index.pick({ x: 5, y: 5 }, 2, false)?.id).toBe("bottom");
  const first = d.pid,
    refFirst = ref.pid;
  d.pageAction("new");
  ref.pageAction("new");
  const page2 = [object("other", 120, 80)];
  d.add(page2);
  fullAdd(ref, page2);
  verify(d, ref);
  d.pageAction("open", first);
  ref.pageAction("open", refFirst);
  verify(d, ref);
  expect(d.index.pick({ x: 5, y: 5 }, 2, false)?.id).toBe("bottom");
});
