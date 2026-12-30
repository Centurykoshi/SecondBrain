import { pool } from "./auth";

// One shared budget across accounts and server instances. Count attempts,
// including timeouts. Never release storage on an ambiguous PUT failure.
export async function reserveR2(
  db: import("pg").PoolClient,
  bytes: number,
) {
  await db.query("select pg_advisory_xact_lock(81702, 1)");
  const { rows: [usage] } = await db.query(`
    with clock as (select (clock_timestamp() at time zone 'UTC')::date as today)
    select today::text as day, sum(reserved_bytes) as used,
      coalesce(sum(reads) filter (where day >= today - 31),0) as reads,
      coalesce(sum(writes) filter (where day >= today - 31),0) as writes
    from sb_r2_usage cross join clock group by today
  `);
  if (!usage) throw Error("R2 quota is not initialized");
  if (bytes && Number(usage.used) + bytes > 8_000_000_000)
    return new Response(null, { status: 507 });
  if (bytes ? Number(usage.writes) >= 800_000 : Number(usage.reads) >= 8_000_000)
    return new Response(null, { status: 429 });
  await db.query(
    `insert into sb_r2_usage(day,reserved_bytes,reads,writes) values ($1,$2,$3,$4)
     on conflict(day) do update set
       reserved_bytes=sb_r2_usage.reserved_bytes+excluded.reserved_bytes,
       reads=sb_r2_usage.reads+excluded.reads,
       writes=sb_r2_usage.writes+excluded.writes`,
    [usage.day, bytes, bytes ? 0 : 1, bytes ? 1 : 0],
  );
}

export async function reserveRead() {
  const db = await pool.connect();
  try {
    await db.query("begin");
    const denied = await reserveR2(db, 0);
    await db.query("commit");
    return denied;
  } catch (err) {
    await db.query("rollback");
    throw err;
  } finally {
    db.release();
  }
}
