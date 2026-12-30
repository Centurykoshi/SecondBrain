import {
  downloadImage,
  uploadImage,
  isCloudImage,
  locator,
} from "./cloudinary";
import { AwsClient } from "aws4fetch";
import { createHash } from "node:crypto";
import { pool } from "./auth";

const {
  R2_ACCOUNT_ID: account,
  R2_BUCKET: bucket,
  R2_ACCESS_KEY_ID: accessKeyId,
  R2_SECRET_ACCESS_KEY: secretAccessKey,
} = process.env;
const r2 =
  account && bucket && accessKeyId && secretAccessKey
    ? new AwsClient({
        accessKeyId,
        secretAccessKey,
        service: "s3",
        region: "auto",
        retries: 2,
      })
    : null;
const path = (owner: string, digest: string) =>
  `https://${account}.r2.cloudflarestorage.com/${bucket}/v1/${encodeURIComponent(owner)}/${digest}`;

export async function readPart(owner: string, digest: string) {
  const { rows } = await pool.query(
    "select payload, bytes from sb_part where owner_id=$1 and digest=$2",
    [owner, digest],
  );
  if (!rows.length) return new Response(null, { status: 404 });
  let bytes = rows[0].payload;
  if (isCloudImage(bytes, rows[0].bytes)) {
    bytes = await downloadImage(owner, digest);
  } else if (!bytes) {
    if (!r2) throw Error("Missing storage configuration");
    const result = await r2.fetch(path(owner, digest));
    if (!result.ok) throw Error("Media unavailable");
    bytes = result.body;
  }
  return new Response(bytes, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function writePart(owner: string, digest: string, data: Buffer) {
  if (
    !data.length ||
    data.length > 3145728 ||
    createHash("sha256").update(data).digest("hex") !== digest
  )
    return new Response(null, { status: 400 });
  const db = await pool.connect();
  let done = false;
  try {
    await db.query("begin");
    await db.query('select id from "user" where id=$1 for update', [owner]);
    const found = await db.query(
      "select 1 from sb_part where owner_id=$1 and digest=$2",
      [owner, digest],
    );
    if (!found.rowCount) {
      let payload: Buffer | null = data;
      if (!r2) {
        const used = await db.query(
          "select coalesce(sum(bytes),0) as total from sb_part where owner_id=$1 and payload is not null",
          [owner],
        );
        if (Number(used.rows[0].total) + data.length > 100 * 1024 * 1024)
          return new Response(null, { status: 413 });
      }
      const uploaded = await uploadImage(owner, digest, data).catch(() => {
        console.warn("Cloudinary upload failed. Using existing media storage.");
        return false;
      });
      if (uploaded) {
        payload = locator;
      } else if (r2) {
        payload = null;
        const result = await r2.fetch(path(owner, digest), {
          method: "PUT",
          body: new Uint8Array(data),
        });
        if (!result.ok) throw Error("Storage failed");
      }
      await db.query(
        "insert into sb_part(owner_id,digest,bytes,payload) values ($1,$2,$3,$4)",
        [owner, digest, data.length, payload],
      );
    }
    await db.query("commit");
    done = true;
    return new Response(null, { status: 204 });
  } finally {
    if (!done) await db.query("rollback");
    db.release();
  }
}
