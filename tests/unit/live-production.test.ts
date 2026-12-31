import { afterEach, beforeEach, expect, test, vi } from "vitest";

const synthetic = vi.hoisted(() => ({ session: vi.fn(), upstream: vi.fn() }));
vi.mock("../../src/server/auth", () => ({
  auth: { api: { getSession: synthetic.session } },
  url: "https://secondbraindump.example",
}));
beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "main");
  vi.stubEnv("LIVE_DICTATION_OWNER_ID", "opaque-synthetic-owner");
  vi.stubEnv("GEMINI_API_KEY", "synthetic-not-real");
  vi.stubEnv("BETTER_AUTH_SECRET", "synthetic-not-real");
  synthetic.session.mockReset();
  synthetic.upstream.mockReset();
  synthetic.upstream.mockResolvedValue(Response.json({ name: "auth_tokens/synthetic" }));
  synthetic.upstream.mockImplementation(async () => Response.json({ name: "auth_tokens/synthetic" }));
  vi.stubGlobal("fetch", synthetic.upstream);
});
afterEach(() => {
  vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules();
});
const req = (origin = "https://secondbraindump.example", ip = "127.0.0.1") =>
  new Request("http://internal:3000/api/dictate/live-token", {
    method: "POST",
    headers: { origin, "sec-fetch-site": "same-origin", "x-live-dictation": "1", "x-real-ip": ip },
  });
test("guest, different account, expired session, auth fault, or unconfigured production cannot mint", async () => {
  const { POST } = await import("../../src/app/api/dictate/live-token/route");
  synthetic.session.mockResolvedValue(null);
  expect((await POST(req())).status).toBe(403);
  synthetic.session.mockResolvedValue({ user: { id: "another-user" } });
  expect((await POST(req())).status).toBe(403);
  synthetic.session.mockRejectedValue(Error("synthetic auth outage"));
  expect((await POST(req())).status).toBe(503);
  synthetic.session.mockResolvedValue({ user: { id: "opaque-synthetic-owner" } });
  expect((await POST(req("https://evil.example"))).status).toBe(403);
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "unapproved-branch");
  expect((await POST(req())).status).toBe(404);
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "main");
  vi.stubEnv("LIVE_DICTATION_OWNER_ID", "");
  expect((await POST(req())).status).toBe(404);
  expect(synthetic.upstream).not.toHaveBeenCalled();
});
test("owner gets only one-use constrained short token, overlapping requests capped across different IPs", async () => {
  const { POST } = await import("../../src/app/api/dictate/live-token/route");
  synthetic.session.mockResolvedValue({ user: { id: "opaque-synthetic-owner" } });
  const responses = await Promise.all(Array.from({ length: 18 }, (_, i) => POST(req(undefined, "127.0.0." + (i + 1)))));
  expect(responses.filter(r => r.status === 200)).toHaveLength(12);
  expect(responses.filter(r => r.status === 429)).toHaveLength(6);
  expect(synthetic.upstream).toHaveBeenCalledTimes(12);
  const data = JSON.parse(synthetic.upstream.mock.calls[0][1].body);
  expect(data.uses).toBe(1);
  expect(Date.parse(data.expireTime)).toBeLessThanOrEqual(Date.now() + 150000);
  expect(Date.parse(data.newSessionExpireTime)).toBeLessThanOrEqual(Date.now() + 30000);
  expect(data.bidiGenerateContentSetup.model).toBe("models/gemini-transcribe-live-1");
  expect(data.bidiGenerateContentSetup.inputAudioTranscription.mode).toBe("SMART");
  const body = await responses.find(r => r.status === 200)!.json();
  expect(Object.keys(body).sort()).toEqual(["expiresAt", "token"]);
});
test("page eligibility is false for guest, nonowner, and unset owner rollout", async () => {
  const { canUseLiveVoice } = await import("../../src/server/live-policy");
  expect(canUseLiveVoice()).toBe(false);
  expect(canUseLiveVoice("another-user")).toBe(false);
  expect(canUseLiveVoice("opaque-synthetic-owner")).toBe(true);
  vi.stubEnv("LIVE_DICTATION_OWNER_ID", "");
  expect(canUseLiveVoice("opaque-synthetic-owner")).toBe(false);
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "preview/voice-notes");
  expect(canUseLiveVoice()).toBe(true);
});
test("best-effort quota rolls over ten minutes and day, even if owner changes IP", async () => {
  const { reserveLiveLease } = await import("../../src/server/live-quota");
  const start = 1000000000;
  for (let window = 0; window < 5; window++) {
    const now = start + window * 600000;
    for (let i = 0; i < 12; i++) expect(reserveLiveLease("owner", req(undefined, "127.0.0." + (i + 1)), now)).toBe(true);
    expect(reserveLiveLease("owner", req(undefined, "127.0.0.111"), now + 500)).toBe(false);
  }
  expect(reserveLiveLease("owner", req(), start + 5 * 600000)).toBe(false);
  expect(reserveLiveLease("owner", req(), start + 86400000)).toBe(true);
});

test("formatter enforces owner access and rejects rewritten speech", async () => {
  const { POST } = await import("../../src/app/api/dictate/format/route");
  const source = "please do not call";
  const request = () => new Request("http://internal:3000/api/dictate/format", {
    method: "POST", body: source, headers: { origin: "https://secondbraindump.example",
      "x-live-dictation": "1", "content-length": String(source.length) },
  });
  synthetic.session.mockResolvedValue(null);
  expect((await POST(request())).status).toBe(403);
  expect(synthetic.upstream).not.toHaveBeenCalled();
  synthetic.session.mockResolvedValue({user:{id:"opaque-synthetic-owner"}});
  for (const value of ["Please call.", "Please do not call."]) {
    synthetic.upstream.mockImplementationOnce(async () => Response.json({
      candidates: [{content: {parts:[{text:value}]}}],
    }));
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({text: value.includes("not") ? value : source});
  }
});
