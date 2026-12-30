import { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { it, expect } from "vitest";
import { cloudBin } from "../../src/server/bin";

it("archives and restores a complete folder atomically and expires only its owner's old entries", async () => {
  const sql = new PGlite();
  try {
    await sql.exec(`create table sb_board(owner_id text,id text,name text,revision integer default 1,modified timestamptz default now(),payload bytea,primary key(owner_id,id));
insert into sb_board(owner_id,id,name,payload) values ('u','a','A','data'),('u','b','B','data'),('v','a','A','data');`);
    const db = {
      connect: async () => ({
        release() {},
        query: async (q: string, p?: unknown[]) => {
          const res = await sql.query<{ payload?: Uint8Array }>(q, p);
          return {
            rows: res.rows.map((r) => ({
              ...r,
              payload: r.payload && Buffer.from(r.payload),
            })),
            rowCount: res.affectedRows || res.rows.length,
          };
        },
      }),
    } as unknown as Pool;
    const folder = {
      kind: "folder",
      name: "Study",
      members: [
        { id: "a", revision: 1 },
        { id: "b", revision: 1 },
      ],
    };
    await expect(
      cloudBin(db, "u", {
        ...folder,
        members: [folder.members[0], { id: "b", revision: 2 }],
      }),
    ).rejects.toThrow("Revision conflict");
    const [item] = await cloudBin(db, "u", folder);
    expect(item.ids).toEqual(["a", "b"]);
    expect(await cloudBin(db, "v")).toEqual([]);
    await expect(cloudBin(db, "v", { restore: item.key })).rejects.toThrow();
    expect(await cloudBin(db, "u", { restore: item.key })).toEqual([]);
    expect(
      (
        await sql.query(
          "select id,revision from sb_board where owner_id='u' order by id",
        )
      ).rows,
    ).toEqual([
      { id: "a", revision: 3 },
      { id: "b", revision: 3 },
    ]);
    await cloudBin(db, "u", {
      kind: "document",
      name: "A",
      members: [{ id: "a", revision: 3 }],
    });
    await sql.exec(
      "update sb_board set modified=now()-interval '31 days' where id like '~bin:%'",
    );
    expect(await cloudBin(db, "u")).toEqual([]);
    expect(
      (await sql.query("select id from sb_board order by id")).rows,
    ).toEqual([{ id: "a" }, { id: "b" }]);
  } finally {
    await sql.close();
  }
}, 30000);
