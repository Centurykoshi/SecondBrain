import { describe, test, expect, vi } from "vitest";
import {
  boardSchema,
  newBoard,
  boardAssetIds,
  normalizeReferenceUrl,
  referenceSchema,
  trailItemSchema,
  shape,
  defaults,
  natural,
  type TrailItem,
  type Asset,
} from "../../src/editor/model";
import { documentSchema } from "../../src/storage/format";
import { pack, unpack } from "../../src/storage/archive";
import { View } from "../../src/editor/View";
const ref = {
  id: "capture",
  title: "Shoreline",
  note: "Remember scale",
  source: "https://example.com/reference",
  created: 1,
};
describe("Paper Trail archive and model", () => {
  test("legacy board is unchanged and URL input accepts only normal web addresses", () => {
    const b = newBoard();
    expect(boardSchema.parse(b)).toEqual(b);
    expect(normalizeReferenceUrl(" HTTPS://Example.com/reference ")).toBe(
      ref.source,
    );
    for (const value of [
      "javascript:alert(1)",
      "data:text/html,yes",
      "file:///secret",
      "https://user:secret@example.com",
      "https://example.com/a\nb",
      "https://example.com/\r",
      "https://example.com/a b",
    ]) {
      expect(normalizeReferenceUrl(value)).toBeUndefined();
      expect(referenceSchema.safeParse({ ...ref, source: value }).success).toBe(
        false,
      );
    }
    expect(
      trailItemSchema.safeParse({ ...ref, kind: "link", source: undefined })
        .success,
    ).toBe(false);
    expect(trailItemSchema.safeParse({ ...ref, kind: "image" }).success).toBe(
      false,
    );
    expect(
      trailItemSchema.safeParse({ ...ref, kind: "note", asset: "x" }).success,
    ).toBe(false);
  });
  test("trail-only media is included in backup and sync manifest, shared media is emitted once", async () => {
    const b = newBoard();
    const trail: TrailItem = { ...ref, kind: "image", asset: "shared" };
    b.paperTrail = [
      trail,
      { ...trail, id: "second", title: "Inbox only", asset: "only" },
    ];
    const img = shape("image", { x: 0, y: 0, w: 10, h: 10 }, defaults);
    img.asset = "shared";
    img.photo = natural;
    img.reference = ref;
    b.pages[0].shapes = [img];
    expect([...boardAssetIds(b)]).toEqual(["shared", "only"]);
    const blob = new Blob(["sample"], { type: "image/png" });
    const asset = (id: string): Asset => ({
      id,
      version: 1,
      w: 10,
      h: 10,
      file: blob,
      thumb: blob,
    });
    const get = vi.fn(async (id: string) => asset(id));
    const store = { get, save: vi.fn(), remove: vi.fn() };
    const archive = unpack(
      new Uint8Array(await (await pack(b, store)).arrayBuffer()),
    );
    expect(archive.assets).toEqual(["shared", "only"]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(archive.board.paperTrail).toEqual(b.paperTrail);
    const digest = "d".repeat(64);
    const media = (id: string) => ({
      id,
      w: 10,
      h: 10,
      file: [digest],
      thumb: [digest],
    });
    expect(
      documentSchema.safeParse({ board: b, assets: [media("shared")] }).success,
    ).toBe(false);
    expect(
      documentSchema.safeParse({
        board: b,
        assets: [media("shared"), media("only")],
      }).success,
    ).toBe(true);
    expect(
      boardSchema.safeParse({ ...b, paperTrail: [trail, trail] }).success,
    ).toBe(false);
  });
  test("placement derives from live pages and follows undo/redo and deletion", () => {
    const e = new View();
    const item: TrailItem = { ...ref, kind: "note" };
    e.commitTrail([item]);
    expect(e.trailPlaced(item.id)).toBe(false);
    const row = shape("note", { x: 0, y: 0, w: 200, h: 200 }, defaults);
    row.reference = ref;
    e.commitTrail([item], [row]);
    expect(e.trailPlaced(item.id)).toBe(true);
    e.undo();
    expect(e.trailPlaced(item.id)).toBe(false);
    e.undo(true);
    expect(e.trailPlaced(item.id)).toBe(true);
    e.remove();
    expect(e.trailPlaced(item.id)).toBe(false);
    e.undo();
    expect(e.trailPlaced(item.id)).toBe(true);
    e.pageAction("trash");
    expect(e.trailPlaced(item.id)).toBe(false);
  });
});
