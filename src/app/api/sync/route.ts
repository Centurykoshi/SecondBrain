import { cloudBin } from "../../../server/bin";
import { auth, url } from "../../../server/auth";
import { pool } from "../../../server/auth";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { digest, allParts, documentSchema } from "../../../storage/format";
import { readPart, writePart } from "../../../server/parts";

const respond = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
async function handle(req: Request) {
  if (!auth) return respond(null, 404);
  if (req.method !== "GET" && req.headers.get("origin") !== url)
    return respond(null, 403);
  const session = await auth.api.getSession({ headers: req.headers });
  const owner = session?.user.id;
  if (!owner || req.headers.get("x-workspace") !== owner)
    return respond(null, 401);
  const params = new URL(req.url).searchParams,
    key = params.get("part"),
    id = params.get("id");
  if (id && !/^[\w-]{1,80}$/.test(id)) return respond(null, 400);
  if (params.has("bin") && req.method === "POST") {
    try {
      return respond(await cloudBin(pool, owner, await req.json()));
    } catch {
      return respond(null, 409);
    }
  }
  if (key !== null) {
    if (!digest.safeParse(key).success) return respond(null, 400);
    if (req.method === "GET") return readPart(owner, key);
    if (req.method === "PUT")
      return writePart(owner, key, Buffer.from(await req.arrayBuffer()));
    return respond(null, 405);
  }
  if (req.method === "GET") {
    if (!id) {
      // Read active rows and bin metadata in one consistent snapshot.
      const index = params.has("index");
      const { rows } = await pool.query(
        `select id,name,revision,
          case when id like '~bin:%' then payload end as marker,
          modified <= now() - interval '720 hours' as expired
          from sb_board where owner_id=$1 and (id not like '~%' or ($2 and id like '~bin:%'))
          order by modified desc`,
        [owner, index],
      );
      const papers = rows
        .filter((r) => !r.marker)
        .map(({ id, name, revision }) => ({ id, name, revision }));
      if (!index) return respond(papers);
      const archived = rows.filter((r) => r.marker);
      const bin = archived.some((r) => r.expired)
        ? await cloudBin(pool, owner)
        : archived.map((r) => JSON.parse(r.marker.toString()));
      return respond({ rows: papers, bin });
    }
    const { rows } = await pool.query(
      "select revision,payload from sb_board where owner_id=$1 and id=$2",
      [owner, id],
    );
    if (!rows.length) return respond(null, 404);
    return new Response(rows[0].payload, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/octet-stream",
        "x-revision": String(rows[0].revision),
      },
    });
  }
  if (req.method !== "POST") return respond(null, 405);
  if (params.has("missing")) {
    const hashes = z
      .array(digest)
      .max(20000)
      .safeParse(await req.json());
    if (!hashes.success) return respond(null, 400);
    const have = await present(owner, hashes.data);
    return respond(hashes.data.filter((k) => !have.has(k)));
  }
  const rev = Number(params.get("rev"));
  if (!Number.isSafeInteger(rev) || rev < 0) return respond(null, 400);
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length > 4000000) return respond(null, 413);
  let doc;
  try {
    doc = documentSchema.parse(
      JSON.parse(
        gunzipSync(data, { maxOutputLength: 64000000 }).toString("utf8"),
      ),
    );
  } catch {
    return respond(null, 400);
  }
  const keys = [...new Set(allParts(doc.assets))];
  if (
    keys.length > 20000 ||
    (keys.length && (await present(owner, keys)).size !== keys.length)
  )
    return respond(null, 422);
  const { board } = doc;
  const args = [owner, board.id, board.name, data];
  const result =
    rev === 0
      ? await pool.query(
          "insert into sb_board(owner_id,id,name,payload) values ($1,$2,$3,$4) on conflict do nothing returning revision",
          args,
        )
      : await pool.query(
          "update sb_board set name=$3,payload=$4,revision=revision+1,modified=now() where owner_id=$1 and id=$2 and revision=$5 returning revision",
          [...args, rev],
        );
  return result.rowCount ? respond(result.rows[0]) : respond(null, 409);
}
async function present(owner: string, keys: string[]) {
  const { rows } = await pool.query(
    "select digest from sb_part where owner_id=$1 and digest=any($2::text[])",
    [owner, keys],
  );
  return new Set(rows.map((row) => row.digest));
}
export { handle as GET, handle as POST, handle as PUT };
