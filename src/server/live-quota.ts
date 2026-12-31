import { createHmac } from "node:crypto";
import { isIP } from "node:net";

export const liveQuota = { tenMinutes: 12, day: 60 } as const;

// This is a trusted-owner pilot. Best-effort per-function-instance limits
// are not a durable cross-instance budget: the provider enforces its own
// project quota. Never enable the pilot for arbitrary signed-up accounts.
type Lease = { time: number; account: string; ip: string };
let leases: Lease[] = [];

export function reserveLiveLease(accountId: string, req: Request, now = Date.now()) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw Error("quota-unconfigured");
  const hash = (kind: string, value: string) =>
    createHmac("sha256", secret).update("secondbrain-live:v1:" + kind + ":" + value).digest("hex");
  const account = hash("account", accountId);
  const rawIP = req.headers.get("x-real-ip") ?? "";
  const ip = hash("ip", isIP(rawIP) ? rawIP : "unknown");
  leases = leases.filter(x => now - x.time < 86400000);
  const windows = [
    [leases, liveQuota.day],
    [leases.filter(x => now - x.time < 600000), liveQuota.tenMinutes],
  ] as const;
  for (const [window, max] of windows) {
    if (window.length >= max ||
        window.filter(x => x.account === account).length >= max ||
        window.filter(x => x.ip === ip).length >= max)
      return false;
  }
  // Synchronous reservation prevents a burst of overlapping requests within
  // the same instance. Provider failures consume an attempt conservatively.
  leases.push({ time: now, account, ip });
  return true;
}
