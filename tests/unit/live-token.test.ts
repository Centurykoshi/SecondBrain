import { afterEach, expect, test, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });
const req = (origin = "https://private-preview.example", header = true) => new Request("https://private-preview.example/api/dictate/live-token", {
  method: "POST",
  headers: { origin, "sec-fetch-site": "same-origin", ...(header ? { "x-live-dictation": "1" } : {}), "x-real-ip": "127.0.0.1" },
});
test("token mint only runs on the designated protected-preview branch and fails closed", async () => {
  const upstream = vi.fn();
  vi.stubGlobal("fetch", upstream);
  vi.stubEnv("GEMINI_API_KEY", "synthetic-not-real");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "preview/voice-notes");
  const { POST } = await import("../../src/app/api/dictate/live-token/route");
  expect((await POST(req())).status).toBe(404);
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "other");
  expect((await POST(req())).status).toBe(404);
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "preview/voice-notes");
  expect((await POST(req("https://external.example"))).status).toBe(403);
  expect((await POST(req(undefined, false))).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
});
test("single-use constrained SMART token, short expiry, no secret, rate cap", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "preview/voice-notes");
  vi.stubEnv("GEMINI_API_KEY", "synthetic-not-real");
  const calls: RequestInit[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/auth_tokens");
    calls.push(init);
    return Response.json({ name: "auth_tokens/synthetic", unrelated: "not exposed" });
  }));
  const { POST } = await import("../../src/app/api/dictate/live-token/route");
  const res = await POST(req());
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  const result = await res.json();
  expect(result.token).toBe("auth_tokens/synthetic");
  expect(result).not.toHaveProperty("unrelated");
  const body = JSON.parse(String(calls[0].body));
  expect(body.uses).toBe(1);
  expect(Date.parse(body.newSessionExpireTime)).toBeLessThanOrEqual(Date.now() + 60000);
  expect(Date.parse(body.expireTime)).toBeLessThanOrEqual(Date.now() + 600000);
  expect(body.bidiGenerateContentSetup).toEqual({
    model: "models/gemini-transcribe-live-1",
    generationConfig: { responseModalities: ["TEXT"] },
    inputAudioTranscription: { languageCodes: [], mode: "SMART" },
  });
  expect((await POST(req())).status).toBe(200);
  expect((await POST(req())).status).toBe(200);
  expect((await POST(req())).status).toBe(429);
  expect(calls).toHaveLength(3);
});

test("public deployment origin and empty POST stream survive internal proxy normalization", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "preview/voice-notes");
  vi.stubEnv("VERCEL_URL", "private-preview.example");
  vi.stubEnv("VERCEL_BRANCH_URL", "branch-preview.example");
  vi.stubEnv("GEMINI_API_KEY", "synthetic-not-real");
  const upstream = vi.fn(async () => Response.json({ name: "auth_tokens/synthetic" }));
  vi.stubGlobal("fetch", upstream);
  const { POST } = await import("../../src/app/api/dictate/live-token/route");
  function proxy(origin: string, body?: Uint8Array, len?: string) {
    return new Request("http://localhost:3000/api/dictate/live-token", {
      method: "POST", headers: { origin, "sec-fetch-site": "same-origin", "x-live-dictation": "1",
        "x-forwarded-host": "evil.example", ...(len === undefined ? {} : { "content-length": len }) },
      body: body as BodyInit | undefined,
    });
  }
  expect((await POST(proxy("https://evil.example"))).status).toBe(403);
  expect((await POST(proxy("http://localhost:3000"))).status).toBe(403);
  expect((await POST(proxy("https://private-preview.example", new Uint8Array([1])))).status).toBe(403);
  expect((await POST(proxy("https://private-preview.example", undefined, "1"))).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
  expect((await POST(proxy("https://private-preview.example", new Uint8Array(0), "0"))).status).toBe(200);
  expect((await POST(proxy("https://branch-preview.example", new Uint8Array(0)))).status).toBe(200);
  expect(upstream).toHaveBeenCalledTimes(2);
});
