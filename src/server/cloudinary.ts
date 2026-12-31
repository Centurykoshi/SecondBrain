import { createHash } from "node:crypto";

const folder = "BrainDump/Uploads";
const nameFor = (owner: string, digest: string) =>
  createHash("sha256").update(owner).digest("hex") + "-" + digest;

function config() {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const key = process.env.CLOUDINARY_API_KEY;
  const secret = process.env.CLOUDINARY_API_SECRET;
  return cloud && key && secret ? { cloud, key, secret } : null;
}

// Existing payloads have exactly the recorded length. Only a shorter
// locator can refer to Cloudinary, even if legacy bytes match the tag.
export const locator = Buffer.from("cld:v1");
export function isCloudImage(payload: Buffer | null, size: number) {
  return size > locator.length && !!payload?.equals(locator);
}

// Legacy inline bytes always have the recorded size, including tiny tails.
export function rawLocator(size: number) {
  const marker = Buffer.from("cld:raw");
  return size === marker.length ? Buffer.from("cld:raw1") : marker;
}
type Resource = "image" | "raw";
const verified = new Set<Resource>();
export async function uploadImage(owner: string, digest: string, data: Buffer) {
  const settings = config();
  // Full-sized chunks can be the beginning of a large, split original.
  if (!settings || data.length < 12 || data.length >= 3145728) return false;
  const type =
    data.subarray(0, 3).toString("hex") === "ffd8ff"
      ? "jpeg"
      : data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        ? "png"
        : data.toString("ascii", 0, 4) === "RIFF" &&
            data.toString("ascii", 8, 12) === "WEBP"
          ? "webp"
          : null;
  if (!type) return false;

  await store(owner, digest, data, "image", type);
  return true;
}

export async function uploadPart(owner: string, digest: string, data: Buffer) {
  if (await uploadImage(owner, digest, data)) return locator;
  // Split originals and non-image fragments must round-trip byte for byte.
  await store(owner, digest, data, "raw", "bin");
  return rawLocator(data.length);
}

async function store(
  owner: string,
  digest: string,
  data: Buffer,
  resource: Resource,
  type: string,
) {
  const settings = config();
  if (!settings) throw Error("Missing image storage configuration");
  const { cloud, key, secret } = settings;
  const params = {
    folder,
    overwrite: "false",
    public_id: nameFor(owner, digest) + (resource === "raw" ? ".bin" : ""),
    timestamp: String(Math.floor(Date.now() / 1000)),
    type: "authenticated",
  };
  const fields = Object.entries(params).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const signed = fields.map(([k, v]) => k + "=" + v).join("&");
  const form = new FormData();
  for (const [k, v] of fields) form.set(k, v);
  form.set(
    "signature",
    createHash("sha256")
      .update(signed + secret)
      .digest("hex"),
  );
  form.set("api_key", key);
  form.set(
    "file",
    new Blob([new Uint8Array(data)], {
      type: resource === "raw" ? "application/octet-stream" : "image/" + type,
    }),
    "image." + type,
  );
  const result = await fetch(
    `https://api.cloudinary.com/v1_1/${cloud}/${resource}/upload`,
    {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    },
  );
  if (!result.ok) throw Error("Image storage unavailable");
  const info = await result.json();
  if (
    info.public_id !== folder + "/" + params.public_id ||
    info.type !== "authenticated" ||
    info.bytes !== data.length ||
    info.resource_type !== resource
  )
    throw Error("Unexpected upload");
  if (!verified.has(resource)) {
    await downloadImage(owner, digest, resource);
    verified.add(resource);
  }
}

export async function downloadImage(
  owner: string,
  digest: string,
  resource: Resource = "image",
) {
  const settings = config();
  if (!settings) throw Error("Missing image storage configuration");
  const path =
    folder + "/" + nameFor(owner, digest) + (resource === "raw" ? ".bin" : "");
  const signature = createHash("sha1")
    .update(path + settings.secret)
    .digest("base64url")
    .slice(0, 8);
  const response = await fetch(
    `https://res.cloudinary.com/${settings.cloud}/${resource}/authenticated/s--${signature}--/${path}`,
    {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    },
  );
  if (!response.ok) throw Error("Image unavailable");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== digest)
    throw Error("Image integrity check failed");
  return bytes;
}
