import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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
}));
vi.mock("../../src/storage/local", () => ({
  Local: class {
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
    db = Promise.resolve({ close() {} });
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
  media(id: string): Promise<Media>;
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
    vi.spyOn(internals, "media").mockImplementation(async (id) => md(id));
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
    expect(internals.media).toHaveBeenCalledTimes(2);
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
    const cloud = new Cloud(
      { id: "synthetic", email: "test@example.com" },
      () => {},
      () => {},
    );
    vi.spyOn(cloud as unknown as Internal, "call").mockResolvedValue(
      new Response("[]"),
    );
    const save = vi.spyOn(cloud, "saveBoard").mockResolvedValue();
    const copied = await cloud.start();
    expect(copied?.id).not.toBe(b.id);
    expect(copied?.paperTrail).toEqual(b.paperTrail);
    expect(copied?.pages[0].shapes[0].asset).toBe("shared");
    expect(fake.saves).toEqual(["shared", "waiting"]);
    expect(save).toHaveBeenCalledWith(copied, undefined);
    expect(removeItem).toHaveBeenCalledTimes(1);
  });
});
