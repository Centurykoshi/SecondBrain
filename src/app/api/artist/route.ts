import { limited, portfolio } from "../../../server/artistFeed";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const name = params.get("artist") ?? "";
  if (!/^[a-z0-9_-]{1,48}$/.test(name))
    return new Response(null, { status: 400 });
  try {
    const rss = await fetch("https://www.artstation.com/" + name + ".rss", {
      next: { revalidate: 900 },
      redirect: "error",
      signal: AbortSignal.timeout(6500),
    });
    const images = portfolio(
      new TextDecoder().decode(await limited(rss, 1_500_000)),
      name,
    );
    const index = params.get("work");
    if (index === null)
      return Response.json(images, {
        headers: { "Cache-Control": "public, max-age=300" },
      });
    const work = images[Number(index)];
    // Only serve a known item from this public feed. Reject stale selections.
    if (
      !/^\d{1,2}$/.test(index) ||
      !work ||
      work.image !== params.get("expected")
    )
      return new Response(null, { status: 409 });
    const image = await fetch(work.image, {
      redirect: "error",
      signal: AbortSignal.timeout(9000),
      cache: "no-store",
    });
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
  } catch {
    return new Response(null, { status: 502 });
  }
}
