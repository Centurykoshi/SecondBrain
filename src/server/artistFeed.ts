import { artworkId, type Artwork } from "../features/artistSearch";

function decode(s: string) {
  return s
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

// Treat descriptions as untrusted text. Never render the feed's HTML.
export function portfolio(xml: string, handle: string): Artwork[] {
  const works: Artwork[] = [];
  const seen = new Set<string>();
  for (const block of xml.split(/<item(?:\s[^>]*)?>/i).slice(1)) {
    const item = block.split(/<\/item>/i, 1)[0];
    const link = decode(item.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? "");
    if (
      !/^https:\/\/(?:www\.)?artstation\.com\/artwork\/[\w-]+\/?$/.test(link) &&
      !(
        link.startsWith("https://" + handle + ".artstation.com/projects/") &&
        /\/projects\/[\w-]+\/?$/.test(link)
      )
    )
      continue;
    const title =
      decode(item.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "").slice(
        0,
        110,
      ) || handle;
    for (const m of decode(item).matchAll(
      /<(?:img|media:content|media:thumbnail|enclosure)\b[^>]*?\s(?:src|url)=["']([^"']+)["']/gi,
    )) {
      const image = m[1];
      if (!validImage(image)) continue;
      const id = artworkId(image);
      if (seen.has(id)) continue;
      seen.add(id);
      works.push({ image, title, link });
      const date = Date.parse(item.match(/<pubDate>(.*?)<\/pubDate>/i)?.[1] ?? "");
      if(Number.isFinite(date)) works[works.length-1].date = date;
    }
  }
  return works;
}

export async function limited(response: Response, max: number) {
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > max
  )
    throw Error("Not available");
  const reader = response.body.getReader();
  const data: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) throw Error("Too large");
      data.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of data) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function validImage(image:string){
  return typeof image==="string" && image.length<=1024 && !image.includes("..") &&
    /^https:\/\/(?:cdna?|cdnb|cdnb\d+|cdna\d+|cdna-static)\.artstation\.com\/p\/assets\/images\/[\w/.-]+\.(?:jpe?g|png|webp)(?:\?[\w=&.-]*)?$/i.test(image);
}
async function publicData(url:string){
  const r=await fetch(url,{next:{revalidate:900},redirect:"error",signal:AbortSignal.timeout(6500),headers:{"User-Agent":"SecondBrainGallery/1.0 (https://secondbraindump.vercel.app/)"}});
  return JSON.parse(new TextDecoder().decode(await limited(r,1_500_000)));
}
export async function projects(name:string,page:number){
  const data = await publicData("https://"+name+".artstation.com/projects.json?page="+page);
  if(!Array.isArray(data.data)) throw Error("Unavailable portfolio");
  const images:Artwork[]=[];
  const seen = new Set<string>();
  for(const row of data.data){
    const hash = row.hash_id || row.permalink || row.slug;
    if(typeof hash!=="string" || !/^[-\w]+$/.test(hash) || row.hide_as_adult || row.is_adult) continue;
    for(const asset of row.assets || []){
      const image=asset.image_url;
      if(!asset.is_image || !validImage(image) || seen.has(artworkId(image))) continue;
      seen.add(artworkId(image));
      images.push({
        image,
        title:String(row.title||name).trim().slice(0,110)||name,
        link:row.hash_id ? "https://www.artstation.com/artwork/"+hash : "https://"+name+".artstation.com/projects/"+hash,
        date:Date.parse(row.published_at||row.created_at)||0,
        thumb:validImage(asset.small_image_url)?asset.small_image_url:undefined
      });
    }
  }
  return {images,more:data.data.length>0 && (page>1 || data.data.length<data.total_count)};
}

export async function museum(name:string,page:number){
  const params = new URLSearchParams({
    q:name, page:String(page), limit:"24",
    fields:"id,title,image_id,artist_title,date_start,is_public_domain",
    "query[term][is_public_domain]":"true"
  });
  const response = await publicData("https://api.artic.edu/api/v1/artworks/search?"+params);
  if(!Array.isArray(response.data)) throw Error("Collection unavailable");
  const images:Artwork[] = [];
  for(const row of response.data){
    if(!row.is_public_domain || typeof row.image_id!=="string" ||
       !/^[a-f0-9-]{36}$/i.test(row.image_id) || !Number.isSafeInteger(row.id)) continue;
    const base = "https://www.artic.edu/iiif/2/"+row.image_id+"/full/";
    images.push({
      title:[row.title,row.artist_title].filter(Boolean).join(" · ").slice(0,110),
      link:"https://www.artic.edu/artworks/"+row.id,
      thumb:base+"200,/0/default.jpg",
      image:base+"843,/0/default.jpg",
      date:Number(row.date_start)||0
    });
  }
  return {images,more:page<response.pagination?.total_pages};
}
