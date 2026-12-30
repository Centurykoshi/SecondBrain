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
test("no secret, unsupported formats and full chunks stay on existing storage", async () => {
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
