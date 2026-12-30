import { isIP } from "node:net";

const LIVE_MODEL = "models/gemini-transcribe-live-1";
const headers = { "Cache-Control": "private, no-store" };
const json = (body: object, status = 200) => Response.json(body, { status, headers });
const attempts = new Map<string, number[]>();
let total: number[] = [];
const limits = { perMinute: 3, perTenMinutes: 8, globalTenMinutes: 24 };

// A live token is never minted by the production app. The designated preview
// must also have Vercel Deployment Protection enabled before it is shared.
function enabled() {
  return process.env.VERCEL_ENV === "preview" &&
    process.env.VERCEL_GIT_COMMIT_REF === "preview/voice-notes";
}

export async function POST(req: Request) {
  if (!enabled()) return json({ error: "Live voice typing is not enabled here." }, 404);
  if (req.headers.get("origin") !== new URL(req.url).origin ||
      req.headers.get("x-live-dictation") !== "1" ||
      (req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin") ||
      req.body)
    return json({ error: "Invalid live voice request." }, 403);
  const key = process.env.GEMINI_API_KEY;
  if (!key) return json({ error: "Live voice typing is not configured." }, 503);
  const now = Date.now();
  const rawIP = req.headers.get("x-real-ip") || "";
  const ip = isIP(rawIP) ? rawIP : "unknown";
  for (const [client, stamps] of attempts)
    if (stamps.every(t => now - t >= 600000)) attempts.delete(client);
  const recent = (attempts.get(ip) ?? []).filter(t => now - t < 600000);
  total = total.filter(t => now - t < 600000);
  if (recent.length >= limits.perTenMinutes ||
      recent.filter(t => now - t < 60000).length >= limits.perMinute ||
      total.length >= limits.globalTenMinutes || attempts.size > 500)
    return json({ error: "Live voice limit reached. Wait and try again." }, 429);
  attempts.set(ip, [...recent, now]); total.push(now);
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(7000)]),
      cache: "no-store",
      body: JSON.stringify({
        uses: 1,
        newSessionExpireTime: new Date(now + 60000).toISOString(),
        expireTime: new Date(now + 600000).toISOString(),
        bidiGenerateContentSetup: {
          model: LIVE_MODEL,
          generationConfig: { responseModalities: ["TEXT"] },
          inputAudioTranscription: { languageCodes: [], mode: "SMART" },
        },
      }),
    });
    if (!res.ok)
      return json({ error: res.status === 429 ? "Live voice quota reached." : "Live voice typing is unavailable." }, res.status === 429 ? 429 : 503);
    const data = await res.json();
    if (typeof data.name !== "string" || !data.name.startsWith("auth_tokens/") || data.name.length > 8192)
      return json({ error: "Live voice typing is unavailable." }, 503);
    return json({ token: data.name, expiresAt: now + 600000 });
  } catch {
    return json({ error: "Live voice typing is unavailable." }, 503);
  }
}
