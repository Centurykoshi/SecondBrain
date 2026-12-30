import { auth, url } from "../../../../server/auth";

export async function POST(req: Request) {
  if (
    !auth ||
    ![
      "/api/auth/sign-in/email",
      "/api/auth/sign-up/email",
      "/api/auth/sign-out",
    ].includes(new URL(req.url).pathname)
  )
    return new Response(null, { status: 404 });
  if (
    req.headers.get("origin") !== url ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return new Response(null, { status: 403 });
  return auth.handler(req);
}
