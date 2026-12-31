import { auth, url } from "../../../../server/auth";
export const dynamic = "force-dynamic";
const headers = {
  "cache-control":"private, no-store, max-age=0",
  "content-type":"text/plain; charset=utf-8",
  "x-content-type-options":"nosniff",
  "content-security-policy":"default-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  "referrer-policy":"same-origin",
  "cross-origin-resource-policy":"same-origin",
  "vary":"Cookie",
};
function enabled(){
  return !process.env.LIVE_DICTATION_OWNER_ID && process.env.VERCEL_ENV==="production";
}
export function GET() {
  if (!enabled()) return new Response(null,{status:404,headers});
  return new Response('<!doctype html><title>Second Brain setup</title><form method="post"><button>Check my signed-in account</button></form>',{headers:{...headers,"content-type":"text/html; charset=utf-8"}});
}
export async function POST(req:Request) {
  if (!enabled() || !auth || !url || req.headers.get("origin")!==new URL(url).origin ||
      req.headers.get("content-type")!=="application/x-www-form-urlencoded")
    return new Response(null,{status:403,headers});
  const session=await auth.api.getSession({headers:req.headers}).catch(()=>null);
  if(!session?.user.id) return new Response(null,{status:401,headers});
  return new Response("Signed-in account ID: "+session.user.id,{headers});
}
