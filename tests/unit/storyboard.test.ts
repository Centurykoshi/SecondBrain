import { test, expect, vi } from "vitest";
import {
  availableStoryFrames,
  frameCamera,
} from "../../src/features/storyboard";
import {
  defaults,
  shape,
  newBoard,
  storyFrameSchema,
  boardSchema,
  boardAssetIds,
} from "../../src/editor/model";
import { View } from "../../src/editor/View";
import { pack, restoreArchive } from "../../src/storage/archive";

test("strict ordered frame metadata, legacy schema and asset-free backup compatibility", async () => {
  const b = newBoard();
  expect(boardSchema.parse(b)).toEqual(b);
  const frame = {
    id: "one",
    page: b.pages[0].id,
    label: "Opening",
    rect: { x: 12, y: 50, w: 460, h: 680 },
  };
  b.storyFrames = [frame, { ...frame, id: "two", label: "Closing" }];
  expect(boardSchema.parse(b).storyFrames).toEqual(b.storyFrames);
  expect(
    boardSchema.safeParse({ ...b, storyFrames: [frame, frame] }).success,
  ).toBe(false);
  expect(
    storyFrameSchema.safeParse({ ...frame, rect: { x: 0, y: 0, w: -1, h: 10 } })
      .success,
  ).toBe(false);
  const store = { get: vi.fn(), save: vi.fn(), remove: vi.fn() };
  const restored = await restoreArchive(await pack(b, store), store);
  expect(restored.storyFrames).toEqual(b.storyFrames);
  expect(boardAssetIds(restored).size).toBe(0);
  expect(store.get).not.toHaveBeenCalled();
});

test("frame fitting, ordering, missing pages and presentation preserve source shapes and editing session", () => {
  const e = new View();
  e.ready = true;
  e.repo = { volatile: false } as unknown as View["repo"];
  e.w = 900;
  e.h = 700;
  vi.spyOn(e, "schedule").mockImplementation(() => {});
  vi.spyOn(e, "message").mockImplementation(() => {});
  const origin = e.pid;
  const first = shape("note", { x: 10, y: 15, w: 150, h: 200 }, defaults);
  e.add([first]);
  e.camera({ version: 1, x: 25, y: 51, zoom: 1.3 });
  e.story = { x: 0, y: 0, w: 200, h: 300 };
  expect(e.addStoryFrame("Opening")).toBe(true);
  const one = e.storyFrames[0];
  e.pageAction("new");
  const second = e.pid;
  e.camera({ version: 1, x: -87, y: 96, zoom: 0.8 });
  e.story = { x: 20, y: -100, w: 300, h: 500 };
  expect(e.addStoryFrame("Closing")).toBe(true);
  const two = e.storyFrames[1];
  e.changeStoryFrame(two.id, "up");
  expect(e.storyFrames.map((f) => f.label)).toEqual(["Closing", "Opening"]);
  e.undo();
  expect(e.storyFrames.map((f) => f.id)).toEqual([one.id, two.id]);
  e.undo(true);
  expect(e.storyFrames.map((f) => f.id)).toEqual([two.id, one.id]);
  e.pageAction("open", origin);
  e.select([first.id]);
  const before = structuredClone(e.session),
    source = e.board,
    selection = [...e.ids];
  expect(e.startWalk()).toBe(true);
  expect(e.pid).toBe(second);
  expect(e.cam).toEqual(frameCamera(two.rect, e.w, e.h));
  expect(e.session).toEqual(before);
  expect(e.cameras).toEqual(before.cameras);
  e.stepWalk(1);
  expect(e.pid).toBe(origin);
  expect(e.cam).toEqual(frameCamera(one.rect, e.w, e.h));
  expect(e.session).toEqual(before);
  e.stepWalk(1);
  expect(e.walking?.index).toBe(1);
  expect(e.board).toBe(source);
  e.stopWalk();
  expect(e.pid).toBe(origin);
  expect(e.session).toEqual(before);
  expect([...e.ids]).toEqual(selection);
  expect(e.storyFrames.length).toBe(2);
  e.pageAction("trash", second);
  expect(availableStoryFrames(e.board).map((f) => f.id)).toEqual([one.id]);
  expect(e.startWalk(two.id)).toBe(false);
  expect(e.startWalk()).toBe(true);
  expect(e.walking?.total).toBe(1);
  e.stopWalk();
  e.changeStoryFrame(one.id, "remove");
  expect(e.startWalk()).toBe(false);
});
