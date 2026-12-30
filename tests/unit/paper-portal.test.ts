import { test, expect, vi } from "vitest";
import {
  boardSchema,
  defaults,
  newBoard,
  newPage,
  shape,
  portalSchema,
  reidentifyBoard,
  boardAssetIds,
} from "../../src/editor/model";
import { portalPreview } from "../../src/features/portal";
import { pack, restoreArchive } from "../../src/storage/archive";
import { View } from "../../src/editor/View";

const card = () => shape("note", { x: 0, y: 0, w: 300, h: 220 }, defaults);
test("preview is bounded vector geometry, no text or media payload, valid legacy compatibility", () => {
  const b = newBoard();
  expect(boardSchema.parse(b)).toEqual(b);
  const p = newPage();
  p.shapes = Array.from({ length: 68 }, (_, i) => {
    const s = card();
    s.x = i * 130 - 900;
    s.y = i * 30 - 1000;
    s.rotation = i * 0.12;
    s.text = "Private label";
    return s;
  });
  const preview = portalPreview(p);
  expect(preview.length).toBeLessThanOrEqual(24);
  expect(
    portalSchema.safeParse({ board: b.id, page: p.id, preview }).success,
  ).toBe(true);
  expect(JSON.stringify(preview)).not.toContain("Private label");
  expect(portalPreview(newPage())).toEqual([]);
  const invalid = { ...preview[0], x: 1, w: 1 };
  expect(
    portalSchema.safeParse({ board: b.id, page: p.id, preview: [invalid] })
      .success,
  ).toBe(false);
  expect(
    portalSchema.safeParse({
      board: "https://evil.test",
      page: p.id,
      preview: [],
    }).success,
  ).toBe(false);
});
test("portal rekeys self links only in editable backup, preserves cross-paper targets and no asset copies", async () => {
  const b = newBoard(),
    p = newPage();
  b.pages.push(p);
  const one = card(),
    two = card();
  one.portal = { board: b.id, page: p.id, preview: [] };
  two.portal = { board: "other", page: "other-page", preview: [] };
  b.pages[0].shapes = [one, two];
  expect(boardSchema.safeParse(b).success).toBe(true);
  const bad = structuredClone(b);
  bad.pages[0].shapes[0].reference = {
    id: "capture",
    title: "No",
    note: "",
    created: 1,
  };
  expect(boardSchema.safeParse(bad).success).toBe(false);
  const copy = reidentifyBoard(b, "copy");
  expect(copy.pages[0].shapes[0].portal!.board).toBe("copy");
  expect(copy.pages[0].shapes[1].portal!.board).toBe("other");
  expect(b.pages[0].shapes[0].portal!.board).toBe(b.id);
  const store = { get: vi.fn(), save: vi.fn(), remove: vi.fn() };
  const restored = await restoreArchive(await pack(b, store), store);
  expect(restored.pages[0].shapes[0].portal!.board).toBe(restored.id);
  expect(restored.pages[0].shapes[1].portal!.board).toBe("other");
  expect(boardAssetIds(restored).size).toBe(0);
  expect(store.get).not.toHaveBeenCalled();
  expect(store.save).not.toHaveBeenCalled();
});
test("missing target navigation is inert before switching", async () => {
  const e = new View();
  const b = e.board;
  e.ready = true;
  vi.spyOn(e, "flush").mockResolvedValue();
  e.repo = {
    volatile: false,
    getBoard: vi.fn(async () => undefined),
  } as unknown as View["repo"];
  vi.spyOn(e, "message").mockImplementation(() => {});
  const camera = { ...e.cam },
    active = e.pid;
  expect(
    await e.followPortal({
      board: "missing",
      page: "missing-page",
      preview: [],
    }),
  ).toBe(false);
  expect(e.board).toBe(b);
  expect(e.cam).toEqual(camera);
  expect(e.pid).toBe(active);
  expect(e.canReturnPortal).toBe(false);
});

test("blocked return retains valid bookmark after unrelated missing destination", async () => {
  const e = new View();
  e.repo = {
    volatile: false,
    getBoard: vi.fn(async () => undefined),
  } as unknown as View["repo"];
  e.ready = true;
  vi.spyOn(e, "flush").mockResolvedValue();
  vi.spyOn(e, "message").mockImplementation(() => {});
  vi.spyOn(e, "schedule").mockImplementation(() => {});
  const origin = e.pid;
  e.pageAction("new");
  const second = e.pid;
  e.pageAction("open", origin);
  expect(
    await e.followPortal({ board: e.board.id, page: second, preview: [] }),
  ).toBe(true);
  expect(
    await e.followPortal({ board: "missing", page: "missing", preview: [] }),
  ).toBe(false);
  e.busy = 1;
  expect(await e.returnPortal()).toBe(false);
  expect(e.canReturnPortal).toBe(true);
  e.busy = 0;
  expect(await e.returnPortal()).toBe(true);
  expect(e.pid).toBe(origin);
  expect(e.canReturnPortal).toBe(false);
});
