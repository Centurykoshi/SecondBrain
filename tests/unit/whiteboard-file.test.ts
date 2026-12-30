import { it, expect, vi, afterEach } from "vitest";
import {
  newBoard,
  defaults,
  newPage,
  shape,
  natural,
  uid,
  type Asset,
} from "../../src/editor/model";
import { pathShape } from "../../src/editor/geometry";
import {
  boardFilename,
  WhiteboardFile,
} from "../../src/storage/whiteboardFile";
import { pack, restoreArchive, unpack } from "../../src/storage/archive";
const assets = new Map<string, Asset>();
const store = {
  get: async (id: string) => assets.get(id),
  save: async (a: Asset) => {
    assets.set(a.id, a);
  },
  remove: async (id: string) => {
    assets.delete(id);
  },
};
function sketch() {
  const b = newBoard("Study: 01");
  const pen = shape("pencil", { x: 0, y: 0, w: 1, h: 1 }, defaults);
  b.pages[0].shapes.push(
    pathShape(pen, [
      [4, 5, 0.2],
      [80, 41, 0.9],
      [125, 7, 0.4],
    ]),
  );
  b.pages.push(newPage("Details"));
  return b;
}
function disk() {
  let blob = new Blob(),
    epoch = 1;
  const write = vi.fn(async (value: Blob) => {
    blob = value;
    epoch++;
  });
  const handle = {
    getFile: async () => ({ size: blob.size, lastModified: epoch }),
    createWritable: async () => ({ write, close: async () => {} }),
  } as unknown as FileSystemFileHandle;
  return {
    handle,
    write,
    read: async () => unpack(new Uint8Array(await blob.arrayBuffer())).board,
    external: () => epoch++,
  };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  assets.clear();
});
it("names downloads after the board", () => {
  expect(boardFilename("Study: 01")).toBe("Study- 01.paperboard");
  expect(boardFilename("")).toBe("Untitled.paperboard");
});
it("retains separate strokes, pressure, pages and image bytes under a fresh ID", async () => {
  const b = sketch();
  const file = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], {
    type: "image/png",
  });
  const id = uid();
  assets.set(id, { version: 1, id, file, thumb: file, w: 20, h: 30 });
  b.pages[1].shapes.push({
    ...shape("image", { x: 20, y: 30, w: 20, h: 30 }, defaults),
    photo: natural,
    asset: id,
  });
  vi.stubGlobal("createImageBitmap", async () => ({
    width: 20,
    height: 30,
    close() {},
  }));
  const imported = await restoreArchive(await pack(b, store), store);
  expect(imported.id).not.toBe(b.id);
  expect(imported.pages[0]).toEqual(b.pages[0]);
  const image = imported.pages[1].shapes[0];
  expect(image.asset).not.toBe(id);
  expect(await assets.get(image.asset!)!.file.arrayBuffer()).toEqual(
    await file.arrayBuffer(),
  );
});
it("coalesces edits and never writes another paper into the linked file", async () => {
  vi.useFakeTimers();
  const b = sketch(),
    d = disk();
  const link = new WhiteboardFile(b.id, d.handle, store, vi.fn());
  link.queue(b);
  link.queue({ ...b, name: "Later" });
  link.queue(newBoard("Other"));
  await vi.advanceTimersByTimeAsync(2000);
  await link.flush();
  expect(d.write).toHaveBeenCalledTimes(1);
  expect((await d.read()).name).toBe("Later");
  expect(link.pending).toBe(false);
});
it("stops on external changes without overwriting the file", async () => {
  const b = sketch(),
    d = disk(),
    error = vi.fn();
  const link = new WhiteboardFile(b.id, d.handle, store, error);
  link.queue(b);
  await link.flush();
  d.external();
  link.queue({ ...b, name: "Later" });
  await link.flush();
  expect(d.write).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith(
    expect.stringContaining("changed elsewhere"),
  );
});
