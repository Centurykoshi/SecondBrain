import { afterEach, expect, test, vi } from "vitest";
import { View } from "../../src/editor/View";
import { newBoard, type Asset, type TrailItem } from "../../src/editor/model";
import * as media from "../../src/features/prepare";

afterEach(() => vi.restoreAllMocks());
const image = (id: string): Asset => {
  const bytes = new Blob(["synthetic image bytes"], { type: "image/png" });
  return { id, version: 1, w: 100, h: 80, file: bytes, thumb: bytes };
};
function fixture() {
  const e = new View();
  e.ready = true;
  e.w = 900;
  e.h = 700;
  vi.spyOn(e, "schedule").mockImplementation(() => {});
  vi.spyOn(e, "message").mockImplementation(() => {});
  return e;
}
const input = {
  kind: "image" as const,
  title: "Synthetic capture",
  note: "Study",
  source: "https://example.com/idea",
};
test("cancel during async save removes orphan media and never commits capture", async () => {
  const e = fixture(),
    abort = new AbortController(),
    asset = image("new");
  vi.spyOn(media, "prepare").mockResolvedValue(asset);
  const save = vi.fn(async () => {
      abort.abort();
    }),
    remove = vi.fn(async () => {});
  e.repo = {
    volatile: false,
    get: vi.fn(),
    save,
    remove,
  } as unknown as View["repo"];
  await expect(
    e.captureTrail(input, new File(["x"], "fixture.png"), abort.signal),
  ).rejects.toThrow("Capture canceled");
  expect(save).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledWith("new");
  expect(e.trail).toEqual([]);
  expect(e.past).toEqual([]);
});
test("identical stored media is reused and never redundantly saved", async () => {
  const e = fixture(),
    asset = image("stored");
  const trail: TrailItem = {
    id: "old",
    kind: "image",
    title: "Existing reference",
    note: "",
    created: 1,
    asset: "stored",
  };
  e.board = { ...e.board, paperTrail: [trail] };
  const save = vi.fn(),
    remove = vi.fn();
  e.repo = {
    volatile: false,
    get: vi.fn(async () => asset),
    save,
    remove,
  } as unknown as View["repo"];
  vi.spyOn(media, "prepare").mockResolvedValue(image("new"));
  await e.captureTrail(input, new File(["x"], "fixture.png"));
  expect(e.trail.map((r) => r.asset)).toEqual(["stored", "stored"]);
  expect(save).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});
test("switching active board before a placed asset resolves leaves new board untouched", async () => {
  const e = fixture(),
    asset = image("stored");
  e.board = {
    ...e.board,
    paperTrail: [
      {
        id: "old",
        kind: "image",
        title: "Existing reference",
        note: "",
        created: 1,
        asset: "stored",
      },
    ],
  };
  let finish: (a: Asset) => void = () => {};
  const get = vi.fn(
    () =>
      new Promise<Asset>((resolve) => {
        finish = resolve;
      }),
  );
  e.repo = { volatile: false, get } as unknown as View["repo"];
  const pending = e.placeTrail("old");
  const next = newBoard("Unrelated");
  e.board = next;
  e.pid = next.pages[0].id;
  finish(asset);
  expect(await pending).toBe(false);
  expect(e.board).toBe(next);
  expect(e.shapes).toEqual([]);
});
