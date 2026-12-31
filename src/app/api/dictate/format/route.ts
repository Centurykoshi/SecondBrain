import { auth, url } from "../../../../server/auth";
import { protectedPreview, productionRollout, ownerMayDictate } from "../../../../server/live-policy";
import { checkedFormat, formatting } from "../../../../server/dictation-format";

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

let reset = 0, used = 0;
const empty = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!productionRollout() && !protectedPreview()) return empty(404);
  if (!allowedOrigin(req) || req.headers.get("x-live-dictation") !== "1" ||
      (req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin"))
    return empty(403);
  const length = Number(req.headers.get("content-length"));
  if (!Number.isInteger(length) || length < 1 || length > 24000) return empty(413);
  try {
    if (productionRollout()) {
      if (!auth) return empty(503);
      const user = (await auth.api.getSession({ headers: req.headers }))?.user.id;
      if (!ownerMayDictate(user)) return empty(403);
    }
    const key = process.env.GEMINI_API_KEY;
    if (!key) return empty(503);
    const source = (await req.text()).trim();
    if (!source || source.length > 6000) return empty(413);
    if (Date.now() >= reset) { reset = Date.now() + 60000; used = 0; }
    if (used >= 12) return empty(429);
    used++;
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", {
      method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(2200)]),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: formatting }] },
        contents: [{ role: "user", parts: [{ text: source }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 4096 },
      }),
    });
    if (!response.ok) return empty(502);
    const result = await response.json();
    const candidate = result.candidates?.[0]?.content?.parts?.[0]?.text;
    return Response.json({ text: checkedFormat(source, candidate) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return empty(503); }
}
