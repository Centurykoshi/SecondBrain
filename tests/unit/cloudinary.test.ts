import { createHash } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import {
  downloadImage,
  isCloudImage,
  locator,
  uploadImage,
} from "../../src/server/cloudinary";

const data = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const digest = createHash("sha256").update(data).digest("hex");
function configure() {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "sample");
  vi.stubEnv("CLOUDINARY_API_KEY", "example");
  vi.stubEnv("CLOUDINARY_API_SECRET", "test-secret");
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  return send;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("legacy payloads and R2 references remain distinct", () => {
  expect(isCloudImage(null, 100)).toBe(false);
  expect(isCloudImage(locator, locator.length)).toBe(false);
  expect(isCloudImage(data, data.length)).toBe(false);
  expect(isCloudImage(locator, data.length)).toBe(true);
});
test("image uploader declines missing settings, unsupported formats and full chunks", async () => {
  const send = configure();
  expect(await uploadImage("owner", digest, Buffer.alloc(50))).toBe(false);
  const chunk = Buffer.alloc(3145728);
  data.copy(chunk);
  expect(await uploadImage("owner", digest, chunk)).toBe(false);
  vi.stubEnv("CLOUDINARY_API_SECRET", undefined);
  expect(await uploadImage("owner", digest, data)).toBe(false);
  expect(send).not.toHaveBeenCalled();
});
test("authenticated uploads are signed, isolated per owner and downloaded intact", async () => {
  const send = configure();
  const ids: string[] = [];
  send.mockImplementation(async (url: string, init: RequestInit) => {
    if (init.method !== "POST") {
      expect(url).toMatch(
        /^https:\/\/res.cloudinary.com\/sample\/image\/authenticated\/s--[\w-]{8}--\/BrainDump\/Uploads\//,
      );
      return new Response(new Uint8Array(data));
    }
    const form = init.body as FormData;
    const id = String(form.get("public_id"));
    expect(form.get("type")).toBe("authenticated");
    expect(form.get("folder")).toBe("BrainDump/Uploads");
    expect(form.get("signature")).toBe(
      createHash("sha256")
        .update(
          `folder=BrainDump/Uploads&overwrite=false&public_id=${id}&timestamp=${form.get("timestamp")}&type=authenticatedtest-secret`,
        )
        .digest("hex"),
    );
    expect(form.has("api_secret")).toBe(false);
    ids.push(id);
    return Response.json({
      public_id: "BrainDump/Uploads/" + id,
      type: "authenticated",
      resource_type: "image",
      bytes: data.length,
    });
  });
  for (const owner of ["first", "second"])
    expect(await uploadImage(owner, digest, data)).toBe(true);
  expect(ids[0]).not.toBe(ids[1]);
  expect(await downloadImage("first", digest)).toEqual(data);
  send.mockResolvedValueOnce(new Response("wrong bytes"));
  await expect(downloadImage("first", digest)).rejects.toThrow("integrity");
});
test("unsuccessful uploads never return a storage pointer", async () => {
  const send = configure();
  send.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await expect(uploadImage("first", digest, data)).rejects.toThrow();
  send.mockResolvedValueOnce(Response.json({ type: "upload" }));
  await expect(uploadImage("first", digest, data)).rejects.toThrow();
});

import { rawLocator } from "../../src/server/cloudinary";
import { writePart, readPart } from "../../src/server/parts";
import { pool } from "../../src/server/auth";

vi.mock("../../src/server/auth", () => ({
  pool: { connect: vi.fn(), query: vi.fn() },
}));

function database() {
  const query = vi.fn(async (sql: string, _params?: unknown[]) => ({
    rowCount: 0,
    rows: sql.includes("sum(bytes)") ? [{ total: 0 }] : [],
  }));
  vi.mocked(pool.connect).mockResolvedValueOnce({
    query,
    release: vi.fn(),
  } as never);
  return query;
}

test("a failed upload or missing configuration rolls back instead of inserting media", async () => {
  const send = configure();
  send.mockResolvedValue(new Response(null, { status: 503 }));
  for (const enabled of [true, false]) {
    if (!enabled) vi.stubEnv("CLOUDINARY_API_SECRET", undefined);
    const query = database();
    expect((await writePart("me", digest, data)).status).toBe(503);
    expect(query.mock.calls.some(([sql]) => sql.includes("insert into"))).toBe(
      false,
    );
    expect(query).toHaveBeenLastCalledWith("rollback");
  }
  expect(send).toHaveBeenCalledTimes(1);
});

test("split originals and tiny tails store only raw Cloudinary references and restore intact", async () => {
  const send = configure();
  for (const size of [3145728, 1, 7, 8]) {
    const bytes = Buffer.alloc(size, 42);
    const key = createHash("sha256").update(bytes).digest("hex");
    send.mockImplementation(async (url: string, init: RequestInit) => {
      if (init.method !== "POST") {
        expect(url).toMatch(
          /\/raw\/authenticated\/s--[\w-]{8}--\/BrainDump\/Uploads\/.*\.bin$/,
        );
        return new Response(new Uint8Array(bytes));
      }
      expect(url).toMatch(/\/raw\/upload$/);
      const form = init.body as FormData;
      expect(form.get("type")).toBe("authenticated");
      expect((form.get("file") as Blob).size).toBe(size);
      return Response.json({
        type: "authenticated",
        resource_type: "raw",
        bytes: size,
        public_id: "BrainDump/Uploads/" + form.get("public_id"),
      });
    });
    const query = database();
    expect((await writePart("me", key, bytes)).status).toBe(204);
    const payload = query.mock.calls.find(([sql]) =>
      sql.includes("insert into"),
    )?.[1]?.[3] as Buffer;
    expect(payload).toEqual(rawLocator(size));
    expect(payload.length).not.toBe(size);
    vi.mocked(pool.query).mockResolvedValueOnce({
      rows: [{ payload, bytes: size }],
    } as never);
    const result = await readPart("me", key);
    expect(bytes.equals(Buffer.from(await result.arrayBuffer()))).toBe(true);
  }
});

test("normal image sync inserts just a locator and old Neon files still open", async () => {
  const send = configure();
  send.mockImplementation(async (_url: string, init: RequestInit) =>
    init.method === "POST"
      ? Response.json({
          type: "authenticated",
          resource_type: "image",
          bytes: data.length,
          public_id:
            "BrainDump/Uploads/" + (init.body as FormData).get("public_id"),
        })
      : new Response(new Uint8Array(data)),
  );
  const query = database();
  expect((await writePart("me", digest, data)).status).toBe(204);
  expect(
    query.mock.calls.find(([sql]) => sql.includes("insert into"))?.[1],
  ).toEqual(["me", digest, data.length, locator]);
  send.mockClear();
  vi.mocked(pool.query).mockResolvedValueOnce({
    rows: [{ payload: data, bytes: data.length }],
  } as never);
  expect(
    Buffer.from(await (await readPart("me", digest)).arrayBuffer()),
  ).toEqual(data);
  expect(send).not.toHaveBeenCalled();
});
