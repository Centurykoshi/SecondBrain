import { limited, portfolio, projects, commons } from "../../../server/artistFeed";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const name = params.get("artist") ?? "";
  const source=params.get("source")||"feed";
  const page=Number(params.get("page")??1);
  if(!["feed","projects","commons"].includes(source)||!Number.isSafeInteger(page)||page<1||page>10000||
    !(source==="commons"?/^[\p{L}\p{N} ._'-]{1,100}$/u.test(name):/^[a-z0-9_-]{1,48}$/.test(name)))
    return new Response(null, { status: 400 });
  try {
    const result=source==="commons"?await commons(name,page):source==="projects"?await projects(name,page):null;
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
    const work = images[Number(index)];
    // Only serve a known item from this public feed. Reject stale selections.
    if (
      !/^\d{1,6}$/.test(index) ||
      !work ||
      work.image !== params.get("expected")
    )
      return new Response(null, { status: 409 });
    const candidates = [work.image];
    if(source==="commons"&&work.thumb) candidates.push(work.thumb.replace("/200px-","/1280px-"));
    if(source!=="commons") candidates.push(work.image.replace("/large/","/medium/"));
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
      return new Response(null, { status: 415 });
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
