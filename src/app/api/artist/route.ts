import { fullAssetPath } from "../../../features/artistSearch";
import { limited, portfolio, projects, topics } from "../../../server/artistFeed";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const name = params.get("artist") ?? "";
  const source=params.get("source")||"feed";
  const page=Number(params.get("page")??1);
  if(!["feed","projects","topics"].includes(source)||!Number.isSafeInteger(page)||page<1||page>10000||
    !(source==="topics"?name.trim() && name.length <= 100 && !Array.from(name).some(c => c.charCodeAt(0) < 32):/^[a-z0-9_-]{1,48}$/.test(name)))
    return new Response(null, { status: 400 });
  try {
    const result=source==="topics"?await topics(name,page):source==="projects"?await projects(name):null;
    const images=result?.images??await (async()=>{
    const rss = await fetch("https://www.artstation.com/" + name + ".rss", {
      next: { revalidate: 900 },
      redirect: "error",
      signal: AbortSignal.timeout(6500),
    });
    return portfolio(
      new TextDecoder().decode(await limited(rss, 1_500_000)),
      name,
    );
    })();
    const index = params.get("work");
    if (index === null)
      return Response.json(result??images, {
        headers: { "Cache-Control": "public, max-age=300" },
      });
    const expected = params.get("expected");
    const atIndex = images[Number(index)];
    // Results may change position between search and import. Never fetch a client URL.
    const work = atIndex?.image === expected ? atIndex :
      source === "topics" ? images.find(item => item.image === expected) : undefined;
    // Only serve a known item from this public feed. Reject stale selections.
    if (
      !/^\d{1,6}$/.test(index) ||
      !work
    )
      return new Response(null, { status: 409 });
    const candidates = [fullAssetPath(work.image), work.image];
    candidates.push(...candidates.map(url => url.replace("/large/", "/medium/")));
    for(const url of new Set(candidates)){
    try{
    const image = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(9000),
      cache: "no-store",
    });
    if(!image.ok)continue;
    const type = image.headers.get("content-type")?.split(";")[0] ?? "";
    if (!/^image\/(jpeg|png|webp)$/.test(type))
      continue;
    return new Response(await limited(image, 4_000_000), {
      headers: {
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    });
    }catch{continue}
    }
    return new Response(null,{status:502});
  } catch {
    return new Response(null, { status: 502 });
  }
}
