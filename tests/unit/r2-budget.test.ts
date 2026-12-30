import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import type { PoolClient } from "pg";
import { expect, test, vi } from "vitest";
import { reserveR2 } from "../../src/server/quota";

vi.mock("../../src/server/auth", () => ({ pool: {} }));

test("R2 storage persists while operation budgets expire independently", async () => {
  const db = new PGlite();
  try {
    await db.exec("create table sb_part(bytes bigint, payload bytea); insert into sb_part values (7999999998,null),(10,'x')");
    await db.exec(readFileSync("db/r2-budget.sql", "utf8"));
    const reserve = (bytes: number) =>
      db.transaction(tx => reserveR2(tx as unknown as PoolClient, bytes));
    expect(await reserve(2)).toBeUndefined();
    expect((await reserve(1))?.status).toBe(507);
    expect(await reserve(0)).toBeUndefined();
    await db.exec("update sb_r2_usage set reads=8000000,writes=800000");
    expect((await reserve(0))?.status).toBe(429);
    await db.exec("update sb_r2_usage set day=day-32");
    expect(await reserve(0)).toBeUndefined();
    expect((await reserve(1))?.status).toBe(507);
    await db.exec("update sb_r2_usage set writes=800000, reserved_bytes=0");
    expect((await reserve(1))?.status).toBe(429);
    expect(await reserve(0)).toBeUndefined();
  } finally {
    await db.close();
  }
}, 60000);
