import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { importOnLogin } from "../../src/storage/devicePapers";
import type { Local } from "../../src/storage/local";
import { Cloud } from "../../src/storage/cloud";
import {
  newBoard,
  shape,
  defaults,
  natural,
  type Board,
  type Asset,
} from "../../src/editor/model";
import { type Media } from "../../src/storage/format";
const fake = vi.hoisted(() => ({
  board: undefined as unknown,
  assets: new Map<string, unknown>(),
  saves: [] as string[],
  manifests: new Map<string, unknown>(),
}));
vi.mock("../../src/storage/local", () => ({
  Local: class {
    revisions = new Map<string, number>();
    async journal() {
      const board = fake.board as Board;
      this.revisions.set(board.id, 1);
      return [{ board, revision: 1 }];
    }
    async getBoard() {
      return structuredClone(fake.board);
    }
    async get(id: string) {
      return fake.assets.get(id);
    }
    async save(asset: { id: string }) {
      fake.saves.push(asset.id);
    }
    async latest() {
      return undefined;
    }
    async session() {
      return undefined;
    }
    db = Promise.resolve({
      close() {},
      get: async (_store: string, key: string) => fake.manifests.get(key),
      transaction: () => ({
        store: {
          get: async () => undefined,
          put: async (value: unknown, key: string) => {
            fake.manifests.set(key, value);
          },
        },
        done: Promise.resolve(),
      }),
    });
  },
}));
const ref = {
  id: "r1",
  title: "Photo",
  note: "Composition",
  source: "https://example.com/",
  created: 1,
};
const token = "b".repeat(64);
const md = (id: string): Media => ({
  id,
  w: 20,
  h: 10,
  file: [token],
  thumb: [token],
});
type Internal = {
  mediaBatch(ids: string[], repair: boolean): Promise<Media[]>;
  call(query?: string, method?: string, body?: BodyInit): Promise<Response>;
  push(board: Board, revision: number): Promise<number>;
};
function specimen() {
  const b = newBoard("Research");
  const photo = shape("image", { x: 0, y: 0, w: 20, h: 10 }, defaults);
  photo.reference = ref;
  photo.asset = "shared";
  photo.photo = natural;
  b.pages[0].shapes = [photo];
  b.paperTrail = [
    { ...ref, kind: "image", asset: "shared" },
    { ...ref, id: "r2", kind: "image", asset: "waiting" },
  ];
  return b;
}
describe("Paper Trail mock sync", () => {
  beforeEach(() => {
    fake.assets.clear();
    fake.saves.length = 0;
    fake.manifests.clear();
    fake.board = undefined;
  });
  afterEach(() => vi.unstubAllGlobals());
  test("upload payload includes the inbox-only asset once, with no new endpoint or orphan on revision conflict", async () => {
    const cloud = new Cloud(
      { id: "synthetic", email: "test@example.com" },
      () => {},
      () => {},
    );
    const internals = cloud as unknown as Internal;
    vi.spyOn(internals, "mediaBatch").mockImplementation(async (ids) =>
      ids.map(md),
    );
    const request = vi
      .spyOn(internals, "call")
      .mockImplementation(async (query, method, body) => {
        expect([query, method]).toEqual(["?rev=7", "POST"]);
        const decoded = await new Response(
          (body as Blob).stream().pipeThrough(new DecompressionStream("gzip")),
        ).json();
        expect(decoded.board.paperTrail).toEqual(specimen().paperTrail);
        expect(decoded.assets.map((a: Media) => a.id)).toEqual([
          "shared",
          "waiting",
        ]);
        return new Response(null, { status: 409 });
      });
    expect(await internals.push(specimen(), 7)).toBe(0);
    expect(request).toHaveBeenCalledTimes(1);
    expect(internals.mediaBatch).toHaveBeenCalledExactlyOnceWith(
      ["shared", "waiting"],
      false,
    );
  });
  test("batch media probes deduplicate and never confirm incomplete uploads", async () => {
    const ids = Array.from({ length: 12 }, (_, i) => "asset-" + i);
    const thumb = new Blob(["shared thumbnail"]);
    for (const id of ids)
      fake.assets.set(id, {
        id,
        version: 1,
        w: 20,
        h: 10,
        file: new Blob([id]),
        thumb,
      });
    const cloud = new Cloud(
      { id: "synthetic", email: "test@example.com" },
      () => {},
      () => {},
    );
    const internals = cloud as unknown as Internal;
    const present = new Set<string>();
    let probes = 0;
    let rejectSecond = true;
    let accepted = 0;
    vi.spyOn(internals, "call").mockImplementation(
      async (query, method, body) => {
        if (query === "?missing" && method === "POST") {
          const digests: string[] = JSON.parse(body as string);
          expect(new Set(digests).size).toBe(digests.length);
          expect(digests.length).toBeLessThanOrEqual(9);
          probes++;
          return Response.json(
            digests.filter((digest) => !present.has(digest)),
          );
        }
        expect(method).toBe("PUT");
        expect(query).toMatch(/^\?part=[0-9a-f]{64}$/);
        if (rejectSecond && accepted === 1) {
          rejectSecond = false;
          throw Error("Interrupted upload");
        }
        expect(fake.manifests.size).toBeLessThan(12);
        const digest = query!.slice(6);
        expect(present.has(digest)).toBe(false);
        present.add(digest);
        accepted++;
        return new Response(null, { status: 200 });
      },
    );
    await expect(internals.mediaBatch(ids.slice(0, 8), false)).rejects.toThrow(
      "Interrupted upload",
    );
    expect(fake.manifests.size).toBe(0);
    expect(present.size).toBe(1);
    expect(
      (await internals.mediaBatch(ids.slice(0, 8), false)).map((m) => m.id),
    ).toEqual(ids.slice(0, 8));
    expect(fake.manifests.size).toBe(8);
    expect(
      (await internals.mediaBatch(ids.slice(8), false)).map((m) => m.id),
    ).toEqual(ids.slice(8));
    expect(fake.manifests.size).toBe(12);
    expect(present.size).toBe(13);
    expect(probes).toBe(3);
    await internals.mediaBatch(ids.slice(0, 8), false);
    expect(probes).toBe(3);
  });
  test("mock guest copy carries both the placed and waiting images with the new board", async () => {
    const b = specimen();
    fake.board = b;
    const asset = (id: string): Asset => ({
      id,
      w: 20,
      h: 10,
      version: 1,
      file: new Blob(["test"]),
      thumb: new Blob(["test"]),
    });
    fake.assets.set("shared", asset("shared"));
    fake.assets.set("waiting", asset("waiting"));
    const removeItem = vi.fn();
    vi.stubGlobal("sessionStorage", {
      getItem: vi.fn(() =>
        JSON.stringify({ account: "synthetic", board: b.id }),
      ),
      removeItem,
    });
    const boards: Board[] = [];
    const photos: { asset: string }[] = [];
    const media: Asset[] = [];
    const prefs = { get: async () => undefined, put: async () => {} };
    const target = {
      owner: "synthetic",
      db: Promise.resolve({
        get: async () => undefined,
        transaction: () => ({
          done: Promise.resolve(),
          objectStore: (name: string) =>
            name === "prefs"
              ? prefs
              : {
                  add: async (value: unknown) => {
                    if (name === "boards")
                      boards.push((value as { board: Board }).board);
                    if (name === "assets") media.push(value as Asset);
                    if (name === "shapes")
                      photos.push(value as { asset: string });
                  },
                },
        }),
      }),
    } as unknown as Local;
    expect(await importOnLogin(target)).toBe(1);
    expect(boards).toHaveLength(1);
    expect(boards[0].id).not.toBe(b.id);
    expect(media).toHaveLength(2);
    expect(media[0].id).not.toBe(media[1].id);
    expect(photos[0].asset).toBe(media[0].id);
    expect(boards[0].paperTrail).toEqual(
      b.paperTrail!.map((item, i) => ({ ...item, asset: media[i].id })),
    );
    expect(removeItem).toHaveBeenCalledTimes(1);
  });
});
