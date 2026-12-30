import { pool } from "../../../../server/auth";
import { cloudBin } from "../../../../server/bin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 401 });
  }

  const { rows } = await pool.query<{ owner_id: string }>(
    `select distinct owner_id from sb_board
     where id like '~bin:%' and modified <= now() - interval '720 hours'`,
  );
  let failures = 0;
  for (const { owner_id } of rows) {
    try {
      await cloudBin(pool, owner_id);
    } catch {
      failures++;
    }
  }
  return Response.json({ failures }, { status: failures ? 500 : 200 });
}
