import { reserveR2, reserveRead } from "./quota";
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
        retries: 0,
      })
    : null;
const path = (owner: string, digest: string) =>
  `https://${account}.r2.cloudflarestorage.com/${bucket}/v1/${encodeURIComponent(owner)}/${digest}`;

export async function readPart(owner: string, digest: string) {
  const { rows } = await pool.query(
    "select payload from sb_part where owner_id=$1 and digest=$2",
    [owner, digest],
  );
  if (!rows.length) return new Response(null, { status: 404 });
  let bytes = rows[0].payload;
  if (!bytes) {
    if (!r2) throw Error("Missing storage configuration");
    const denied = await reserveRead();
    if (denied) return denied;
    const result = await r2.fetch(path(owner, digest), { redirect: "error" });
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
      if (!r2) {
        const used = await db.query(
          "select coalesce(sum(bytes),0) as total from sb_part where owner_id=$1 and payload is not null",
          [owner],
        );
        if (Number(used.rows[0].total) + data.length > 100 * 1024 * 1024)
          return new Response(null, { status: 413 });
      } else {
        const denied = await reserveR2(db, data.length);
        if (denied) return denied;
        await db.query("commit");
        done = true;
        const result = await r2.fetch(path(owner, digest), {
          method: "PUT",
          redirect: "error",
          body: new Uint8Array(data),
        });
        if (!result.ok) throw Error("Storage failed");
        await db.query(
          "insert into sb_part(owner_id,digest,bytes,payload) values ($1,$2,$3,null) on conflict do nothing",
          [owner, digest, data.length],
        );
        return new Response(null, { status: 204 });
      }
      await db.query(
        "insert into sb_part(owner_id,digest,bytes,payload) values ($1,$2,$3,$4)",
        [owner, digest, data.length, r2 ? null : data],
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
