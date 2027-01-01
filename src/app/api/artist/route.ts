import { limited, portfolio, projects, museum } from "../../../server/artistFeed";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if(process.env.VERCEL_ENV==="preview" && params.get("artist")==="topiccheck"){
    const query="Genshin%20Impact";
    const root="https://www.artstation.com";
    return Response.json(await Promise.all([
      root+"/api/v2/search/projects.json?query="+query+"&page=1&per_page=24",
      root+"/search/projects.json?q="+query+"&page=1",
      root+"/search?sort_by=relevance&query="+query,
      root+"/api/v2/search/projects.json",
      root+"/rss?tags=genshinimpact",
      "https://www.bing.com/search?format=rss&q=site%3Aartstation.com%2Fartwork%2F%20"+query,
      root+"/projects/9N42xy.json",
      root+"/artwork/9N42xy"
    ].map(async (url,i)=>{
      try{
        const response=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(8000),headers:{"User-Agent":"SecondBrainGallery/1.0 (https://secondbraindump.vercel.app/)",...(i===3?{"Content-Type":"application/json"}:{})},...(i===3?{method:"POST",body:JSON.stringify({query:"Genshin Impact",page:1,per_page:24,sort_by:"relevance"})}:{})});
        const body=await response.text();
        return [response.status,body.length,body.slice(0,response.ok?1300:60)]
      }catch(e){return String(e)}
    })));
  }
  const name = params.get("artist") ?? "";
  const source=params.get("source")||"feed";
  const page=Number(params.get("page")??1);
  if(!["feed","projects","museum"].includes(source)||!Number.isSafeInteger(page)||page<1||page>10000||
    !(source==="museum"?/^[\p{L}\p{N} ._'-]{1,100}$/u.test(name):/^[a-z0-9_-]{1,48}$/.test(name)))
    return new Response(null, { status: 400 });
  try {
    const result=source==="museum"?await museum(name,page):source==="projects"?await projects(name):null;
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
    if(source!=="museum") candidates.push(work.image.replace("/large/","/medium/"));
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
