import { isIP } from "node:net";
import { auth, url } from "../../../../server/auth";
import { protectedPreview, productionRollout, ownerMayDictate } from "../../../../server/live-policy";
import { reserveLiveLease } from "../../../../server/live-quota";

const LIVE_MODEL = "models/gemini-transcribe-live-1";
const headers = { "Cache-Control": "private, no-store" };
const json = (body: object, status = 200) => Response.json(body, { status, headers });
const attempts = new Map<string, number[]>();
let total: number[] = [];
const limits = { perMinute: 3, perTenMinutes: 8, globalTenMinutes: 24 };

function issue(error: string, status: number, phase: string) {
  // Operational diagnostics are categorical only: never log request headers,
  // audio, content, token values, provider response bodies, or API keys.
  console.warn("[live-dictation]", phase, status);
  return json({ error, phase }, status);
}

function allowedOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  // Vercel's internal Request URL can differ from the public HTTPS hostname.
  // Only trust deployment-provided hostnames, never forwarded request headers.
  if (productionRollout()) {
    if (!url) return false;
    try {
      const canonical = new URL(url);
      return canonical.protocol === "https:" && origin === canonical.origin;
    }
    catch { return false; }
  }
  const configured = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .filter((host): host is string => !!host)
    .map(host => `https://${host}`);
  return (configured.length ? configured : [new URL(req.url).origin]).includes(origin);
}

async function emptyBody(req: Request) {
  const length = req.headers.get("content-length");
  if (length !== null && length !== "0") return false;
  if (!req.body) return true;
  // Some deployment adapters represent an empty POST as a non-null stream.
  // Check the first read rather than treating the mere presence as payload.
  const reader = req.body.getReader();
  try {
    // Permit empty chunks from stream adapters; reject content immediately.
    for (let i = 0; i < 4; i++) {
      const chunk = await reader.read();
      if (chunk.done) return true;
      if (chunk.value.byteLength) return false;
    }
    return false;
  } catch {
    return false;
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function POST(req: Request) {
  const preview = protectedPreview(), production = productionRollout();
  if (!preview && !production) return issue("Live voice typing is not enabled here.", 404, "live-disabled");
  if (!allowedOrigin(req))
    return issue("Invalid live voice request.", 403, "origin");
  if (req.headers.get("x-live-dictation") !== "1" ||
      (req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin"))
    return issue("Invalid live voice request.", 403, "header");
  if (!(await emptyBody(req)))
    return issue("Invalid live voice request.", 403, "body");
  let owner: string | undefined;
  if (production) {
    if (!auth) return issue("Live voice typing is unavailable.", 503, "auth-unavailable");
    try { owner = (await auth.api.getSession({ headers: req.headers }))?.user.id; }
    catch { return issue("Live voice typing is unavailable.", 503, "auth-unavailable"); }
    if (!ownerMayDictate(owner)) return issue("Live voice typing is unavailable.", 403, "account-ineligible");
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) return issue("Live voice typing is not configured.", 503, "key-missing");
  if (production && owner) {
    try {
      if (!reserveLiveLease(owner, req))
        return issue("Live voice limit reached. Wait and try again.", 429, "local-limit");
    } catch {
      return issue("Live voice typing is unavailable.", 503, "quota-unavailable");
    }
  }
  const now = Date.now();
  const tokenLifetime = production ? 150000 : 600000;
  if (preview) {
    const rawIP = req.headers.get("x-real-ip") || "";
    const ip = isIP(rawIP) ? rawIP : "unknown";
    for (const [client, stamps] of attempts)
      if (stamps.every(t => now - t >= 600000)) attempts.delete(client);
    const recent = (attempts.get(ip) ?? []).filter(t => now - t < 600000);
    total = total.filter(t => now - t < 600000);
    if (recent.length >= limits.perTenMinutes ||
        recent.filter(t => now - t < 60000).length >= limits.perMinute ||
        total.length >= limits.globalTenMinutes || attempts.size > 500)
      return issue("Live voice limit reached. Wait and try again.", 429, "local-limit");
    attempts.set(ip, [...recent, now]); total.push(now);
  }
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(7000)]),
      cache: "no-store",
      body: JSON.stringify({
        uses: 1,
        newSessionExpireTime: new Date(now + (production ? 30000 : 60000)).toISOString(),
        expireTime: new Date(now + tokenLifetime).toISOString(),
        bidiGenerateContentSetup: {
          model: LIVE_MODEL,
          generationConfig: { responseModalities: ["TEXT"] },
          inputAudioTranscription: { languageCodes: [], mode: "SMART" },
        },
      }),
    });
    if (!res.ok)
      return issue(res.status === 429 ? "Live voice quota reached." : "Live voice typing is unavailable.", res.status === 429 ? 429 : 503, `provider-http-${res.status}`);
    const data = await res.json();
    if (typeof data.name !== "string" || !data.name.startsWith("auth_tokens/") || data.name.length > 8192)
      return issue("Live voice typing is unavailable.", 503, "provider-response");
    return json({ token: data.name, expiresAt: now + tokenLifetime });
  } catch {
    return issue("Live voice typing is unavailable.", 503, "provider-network");
  }
}
