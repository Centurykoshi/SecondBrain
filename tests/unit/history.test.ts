import { expect, test } from "vitest";
import { Document } from "../../src/editor/Document";
import { defaults, shape } from "../../src/editor/model";
test("one command for grouping, duplicate, delete and redo", () => {
  const d = new Document();
  d.add([1, 2].map((x) => shape("star", { x, y: 0, w: 5, h: 5 }, defaults)));
  d.action("Group");
  d.duplicate();
  expect(d.shapes).toHaveLength(4);
  expect(d.selected[0].group).not.toEqual(d.shapes[0].group);
  d.remove();
  d.undo();
  expect(d.shapes.length).toBe(4);
  d.undo(true);
  expect(d.shapes.length).toBe(2);
});
test("recover deleted page", () => {
  const d = new Document();
  const id = d.pid;
  d.pageAction("trash");
  d.pageAction("recover", id);
  expect(d.board.pages[0].deleted).toBe(false);
});
