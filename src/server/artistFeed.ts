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
  const body=await publicData("https://www.artstation.com/users/"+name+"/projects.json?page="+page+"&per_page=24");
  if(!Array.isArray(body.data)) throw Error();
  const images:Artwork[]=[];
  for(const row of body.data){
    const cover=row.cover?.large_image_url || row.cover_url || row.cover?.small_image_url || row.cover?.thumb_url;
    if(!validImage(cover)||typeof row.hash_id!=="string"||!/^[-\w]+$/.test(row.hash_id)||row.hide_as_adult||row.is_adult)continue;
    const image=cover.replace(/\/(?:small|\w+_square|medium)\//,"/large/");
    images.push({image,title:String(row.title||name).trim().slice(0,110)||name,link:"https://www.artstation.com/artwork/"+row.hash_id,date:Date.parse(row.published_at||row.created_at)||0,
      thumb:validImage(row.cover?.small_image_url)?row.cover.small_image_url:cover===image?undefined:cover});
  }
  return {images,more:body.data.length>0 && (body.total_count==null||page*(body.per_page||body.data.length)<body.total_count)};
}
function upload(url:unknown):url is string{
  return typeof url==="string" && url.length<1800 && url.startsWith("https://upload.wikimedia.org/wikipedia/commons/") && !url.includes("..");
}
export async function commons(name:string,page:number){
  const params=new URLSearchParams({action:"query",format:"json",formatversion:"2",generator:"search",gsrnamespace:"6",gsrsearch:name+" filetype:bitmap",gsrlimit:"24",gsroffset:String((page-1)*24),prop:"imageinfo",iiprop:"url|mime|timestamp",iiurlwidth:"200"});
  const data=await publicData("https://commons.wikimedia.org/w/api.php?"+params);
  if(data.error)throw Error();
  const images:Artwork[]=[];
  for(const row of data.query?.pages??[]){
    const info=row.imageinfo?.[0];
    if(!upload(info?.url)||!upload(info.thumburl)||!/^image\/(jpeg|png|webp)$/.test(info.mime)||!Number.isSafeInteger(row.pageid)) continue;
    images.push({title:String(row.title).replace(/^File:/,"").slice(0,110),image:info.url,thumb:info.thumburl,date:Date.parse(info.timestamp)||0,link:"https://commons.wikimedia.org/?curid="+row.pageid});
  }
  return {images,more:!!data.continue};
}
