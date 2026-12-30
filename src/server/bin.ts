import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import type { BinEntry } from "../storage/bin";

// Normal document IDs use only letters, digits, underscores and dashes.
// A reserved namespace keeps archived payloads outside all normal reads/writes.
const request = z.union([
  z.object({ restore: z.string().uuid() }),
  z.object({
    kind: z.enum(["document", "folder"]),
    name: z.string().max(150),
    tint: z
      .string()
      .regex(/^#[a-f0-9]{6}$/i)
      .optional(),
    members: z
      .array(
        z.object({
          id: z.string().regex(/^[\w-]{1,80}$/),
          revision: z.number().int().positive(),
        }),
      )
      .max(10000),
  }),
]);

export async function cloudBin(db: Pool, owner: string, action?: unknown) {
  const client = await db.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(hashtext($1))", [
      "bin:" + owner,
    ]);
    const run = (sql: string, values: unknown[] = []) =>
      client.query(sql, [owner, ...values]);
    // Expire only entries that were explicitly moved to the bin.
    if (action === undefined)
      await run(`with expired as (
 select substring(id from 6) as token from sb_board where owner_id=$1 and id like '~bin:%' and modified <= now()-interval '720 hours'
 ) delete from sb_board b using expired e where b.owner_id=$1 and
 (b.id='~bin:'||e.token or b.id like '~doc:'||e.token||':%')`);
    if (action !== undefined) {
      const parsed = request.parse(action);
      if ("restore" in parsed) {
        const token = parsed.restore;
        const marker = await run(
          "select payload from sb_board where owner_id=$1 and id=$2 and modified > now()-interval '720 hours' for update",
          ["~bin:" + token],
        );
        if (!marker.rowCount) throw Error("Expired");
        const item: BinEntry = JSON.parse(marker.rows[0].payload.toString());
        const result = await run(
          "update sb_board set id=substring(id from 43),revision=revision+1,modified=now() where owner_id=$1 and id like $2",
          ["~doc:" + token + ":%"],
        );
        if (result.rowCount !== item.ids.length)
          throw Error("Incomplete group");
        await run("delete from sb_board where owner_id=$1 and id=$2", [
          "~bin:" + token,
        ]);
      } else {
        const { members, kind, name, tint } = parsed;
        if (kind === "document" && members.length !== 1)
          throw Error("Expected one paper");
        const key = randomUUID();
        const entry: BinEntry = {
          key,
          kind,
          name,
          tint,
          ids: members.map((m) => m.id),
          deleted: Date.now(),
        };
        if (members.length) {
          const moved = await run(
            `update sb_board b set id=$2||b.id,revision=b.revision+1,modified=now()
 from unnest($3::text[], $4::integer[]) as expected(id,rev)
 where b.owner_id=$1 and b.id=expected.id and b.revision=expected.rev`,
            ["~doc:" + key + ":", entry.ids, members.map((m) => m.revision)],
          );
          if (moved.rowCount !== members.length)
            throw Error("Revision conflict");
        }
        await run(
          "insert into sb_board(owner_id,id,name,payload) values($1,$2,$3,$4)",
          ["~bin:" + key, name, Buffer.from(JSON.stringify(entry))],
        );
      }
    }
    const result = await run(
      "select payload from sb_board where owner_id=$1 and id like '~bin:%' order by modified desc",
    );
    const items: BinEntry[] = result.rows.map((row) =>
      JSON.parse(row.payload.toString()),
    );
    await client.query("commit");
    return items;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}
