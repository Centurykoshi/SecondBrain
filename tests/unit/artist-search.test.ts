import { afterEach, expect, it, vi } from "vitest";
import { artistSearch, artworkId, smallPreview } from "../../src/features/artistSearch";
import { portfolio, limited } from "../../src/server/artistFeed";
import { GET } from "../../src/app/api/artist/route";

const link = "https://www.artstation.com/artwork/abc";
const image =
  "https://cdna.artstation.com/p/assets/images/images/123/large/art.jpg?123";
const feed =
  "<rss><channel><item><title><![CDATA[Rain &amp; light]]></title><link>" +
  link +
  '</link><description><![CDATA[<img src="' +
  image +
  '"><img src="' +
  image +
  '"><img src="https://example.com/not-art.jpg">]]></description></item></channel></rss>';
const route = (q: string) =>
  GET(new Request("https://example.org/api/artist?" + q));
afterEach(() => {
  vi.unstubAllGlobals();
});
it("handles spoken artist names and keeps queries intact", () => {
  expect(artistSearch("Sam Yang").handle).toBe("samdoesarts");
  expect(artistSearch("@WLOP").handle).toBe("wlop");
  expect(artistSearch("Guwe").handle).toBe("guweiz");
  expect(new URL(artistSearch("A & B").google).searchParams.get("q")).toBe(
    "A & B artwork",
  );
});
it("extracts one source per image from public project descriptions", () => {
  expect(portfolio(feed, "artist")).toEqual([
    { image, link, title: "Rain & light" },
  ]);
  expect(
    portfolio(feed.replace(link, "https://example.org/redirect"), "artist"),
  ).toEqual([]);
  expect(
    portfolio(
      feed.replaceAll("cdna.artstation.com", "cdna.artstation.com.example.org"),
      "artist",
    ),
  ).toEqual([]);
});
it("rejects invalid handles before provider requests", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect((await route("artist=..%2Fother")).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});
it("refuses an image when the feed has changed", async () => {
  const fetcher = vi.fn(async () => new Response(feed));
  vi.stubGlobal("fetch", fetcher);
  expect((await route("artist=wlop&work=0&expected=wrong")).status).toBe(409);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("fetches only a matched image and limits oversized responses", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(feed))
    .mockResolvedValueOnce(
      new Response("sample", { headers: { "content-type": "image/jpeg" } }),
    );
  vi.stubGlobal("fetch", fetcher);
  const result = await route(
    "artist=wlop&work=0&expected=" + encodeURIComponent(image),
  );
  expect(await result.text()).toBe("sample");
  expect(fetcher.mock.calls[1][0]).toBe(image);
  await expect(limited(new Response("abc"), 2)).rejects.toThrow();
});
it("returns a recoverable error for unavailable portfolios", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 403 })),
  );
  expect((await route("artist=wlop")).status).toBe(502);
});

it("reads past both old caps and resolves profile links",()=>{
  const many=Array.from({length:105},(_,i)=>feed.replaceAll("art.jpg",i+".jpg")).join("");
  expect(portfolio(many,"artist")).toHaveLength(105);
  expect(artistSearch("https://www.artstation.com/WLOP/").handle).toBe("wlop");
});

it("matches the same asset on different ArtStation CDN hosts and sizes",()=>{
  const small=smallPreview(image).replace("cdna.","cdnb.").split("?")[0];
  expect(small).toContain("/small/");
  expect(artworkId(small)).toBe(artworkId(image));
});
it("allows import beyond the old two-digit index",async()=>{
  const xml=Array.from({length:104},(_,i)=>feed.replaceAll("art.jpg",i+".jpg")).join("");
  const fetcher=vi.fn().mockResolvedValueOnce(new Response(xml))
    .mockResolvedValueOnce(new Response("ok",{headers:{"content-type":"image/jpeg"}}));
  vi.stubGlobal("fetch",fetcher);
  const expected=image.replace("art.jpg","103.jpg");
  const r=await route("artist=wlop&work=103&expected="+encodeURIComponent(expected));
  expect(await r.text()).toBe("ok");
  expect(fetcher.mock.calls[1][0]).toBe(expected);
});

it("reads individual images from older public projects and excludes unrelated hosts", async()=>{
  const assets=[image,image.replace("art.jpg","drawing.jpg"),"https://example.com/a.jpg"].map(image_url=>({is_image:true,image_url}));
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({data:[{hash_id:"abc",title:"Study",assets}],total_count:3})));
  const r=await route("artist=guweiz&source=projects");
  expect((await r.json()).images).toHaveLength(2);
});

it("searches topics with spaces and keeps only public ArtStation covers",async()=>{
  const row={hash_id:"abc",title:"Beidou",user:{full_name:"Raiko"},smaller_square_cover_url:image.replace("/large/","/smaller_square/")};
  const fetcher=vi.fn(async (url:string)=>{
    const params=new URL(url).searchParams;
    expect(params.get("query")).toBe("Genshin Impact");
    expect(params.get("page")).toBe("2");
    return Response.json({total_count:60,data:[row,row,{...row,is_adult_content:true,smaller_square_cover_url:image.replace("art.jpg","other.jpg")},{...row,smaller_square_cover_url:"https://example.org/image.jpg"}]});
  });
  vi.stubGlobal("fetch",fetcher);
  const response=await route("artist=Genshin+Impact&source=topics&page=2");
  expect(await response.json()).toEqual({images:[{image,thumb:row.smaller_square_cover_url,author:"Raiko",title:"Beidou",link}],more:true});
  expect((await route("artist=Monet&source=museum")).status).toBe(400);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("imports a timestamped landscape cover at full size after a search reorder", async () => {
  const cover = image.replace("/large/", "/20161201111646/smaller_square/");
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({data:[
    {hash_id:"other",smaller_square_cover_url:image.replace("art.jpg","other.jpg")},
    {hash_id:"abc",smaller_square_cover_url:cover}
  ]})).mockResolvedValueOnce(new Response("full", { headers: { "content-type":"image/jpeg" }}));
  vi.stubGlobal("fetch",fetcher);
  const r = await route("source=topics&artist=landscape&work=0&expected="+encodeURIComponent(cover.replace("/smaller_square/","/large/")));
  expect(await r.text()).toBe("full");
  expect(fetcher.mock.calls[1][0]).toBe(image);
});
it("rejects a removed topic result instead of importing a different work", async () => {
  const fetcher=vi.fn(async()=>Response.json({data:[{hash_id:"abc",smaller_square_cover_url:image}]}));
  vi.stubGlobal("fetch",fetcher);
  expect((await route("source=topics&artist=landscape&work=0&expected=https://example.org/x.jpg")).status).toBe(409);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
