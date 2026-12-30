import { auth, googleEnabled, url } from "../../../../server/auth";

const social = "/api/auth/sign-in/social";
const callback = "/api/auth/callback/google";
const emailRoutes = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-up/email",
  "/api/auth/sign-out",
]);

export async function POST(req: Request) {
  const path = new URL(req.url).pathname;
  const isSocial = path === social && googleEnabled;
  if (!auth || (!emailRoutes.has(path) && !isSocial))
    return new Response(null, { status: 404 });
  if (
    req.headers.get("origin") !== url ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return new Response(null, { status: 403 });
  if (isSocial) {
    // Browser requests may select only Google. Server supplies all callbacks;
    // no client-directed redirect, arbitrary scopes, idToken or account link.
    const body = await req
      .clone()
      .json()
      .catch(() => null);
    if (!body || body.provider !== "google" || Object.keys(body).length !== 1)
      return new Response(null, { status: 400 });
    // Don't switch an authenticated session to another account silently.
    if (await auth.api.getSession({ headers: req.headers }))
      return new Response(null, { status: 409 });
    const headers = new Headers(req.headers);
    headers.delete("content-length");
    return auth.handler(
      new Request(req.url, {
        method: "POST",
        headers,
        body: JSON.stringify({
          provider: "google",
          callbackURL: new URL("/?signedIn=google", url!).href,
          errorCallbackURL: new URL("/?authError=google", url!).href,
          disableRedirect: true,
        }),
      }),
    );
  }
  return auth.handler(req);
}

export async function GET(req: Request) {
  if (!auth || !googleEnabled || new URL(req.url).pathname !== callback)
    return new Response(null, { status: 404 });
  // Google redirects cross-origin; Better Auth validates state, PKCE,
  // provider token and callback origin before creating a session.
  return auth.handler(req);
}
