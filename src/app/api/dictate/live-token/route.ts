import { auth } from "../../../../server/auth";

export const dynamic = "force-dynamic";

// Temporary self lookup during owner configuration. No token minting.
export async function GET(req:Request) {
  const headers = {
    "cache-control":"private, no-store, max-age=0",
    "content-type":"text/plain; charset=utf-8",
    "x-content-type-options":"nosniff",
    "content-security-policy":"default-src 'none'; frame-ancestors 'none'",
    "referrer-policy":"no-referrer",
    "cross-origin-resource-policy":"same-origin",
    "vary":"Cookie",
  };
  if (!auth || process.env.LIVE_DICTATION_OWNER_ID || process.env.VERCEL_ENV!=="production" ||
      req.headers.get("sec-fetch-dest")!=="document" || req.headers.get("sec-fetch-site")==="cross-site")
    return new Response(null,{status:404,headers});
  const session=await auth.api.getSession({headers:req.headers}).catch(()=>null);
  if(!session?.user.id) return new Response(null,{status:401,headers});
  return new Response("Signed-in account ID: "+session.user.id,{headers});
}
