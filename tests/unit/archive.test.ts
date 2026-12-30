import { test, expect, vi } from "vitest";
import { pack, unpack } from "../../src/storage/archive";
import { newBoard } from "../../src/editor/model";
import { zipSync } from "fflate";
test("round trip and reject duplicate page IDs", async () => {
  const b = newBoard(),
    store = { get: vi.fn(), remove: vi.fn(), save: vi.fn() };
  const read = async () =>
    unpack(new Uint8Array(await (await pack(b, store)).arrayBuffer()));
  expect((await read()).board).toEqual(b);
  b.pages.push(b.pages[0]);
  await expect(read()).rejects.toThrow("Duplicate");
});
test("reject unsafe paths", () =>
  expect(() =>
    unpack(zipSync({ "../bad": new Uint8Array() }, { level: 0 })),
  ).toThrow("Unsafe"));
