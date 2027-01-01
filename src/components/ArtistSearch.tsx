import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Star, Plus, Search, X } from "lucide-react";
import type { Editor } from "../editor/Editor";
import { artistSearch, artworkId, smallPreview, type Artwork } from "../features/artistSearch";
import s from "./ArtistSearch.module.css";

type Source = "feed" | "projects" | "museum";
type Result = Artwork & { source: Source; page: number; index: number; query: string };
const savedKey = "artist-search.favorites.v1";
function favorites(): string[] {
  try {
    const values = JSON.parse(localStorage.getItem(savedKey) || "[]");
    if (Array.isArray(values)) return values.filter(x => typeof x === "string");
  } catch {}
  return [];
}

export function ArtistSearch({ e }: { e: Editor }) {
  const [input, setInput] = useState("");
  const [name, setName] = useState("");
  const [works, setWorks] = useState<Result[]>([]);
  const [saved, setSaved] = useState(favorites);
  const [source, setSource] = useState<Source>("feed");
  const [filter, setFilter] = useState("");
  const [oldest, setOldest] = useState(false);
  const [limit, setLimit] = useState(24);
  const [loading, setLoading] = useState(false);
  const [next, setNext] = useState(0);
  const sentinel = useRef<HTMLButtonElement>(null);
  const matches = works.filter(w => w.title.toLowerCase().includes(filter.trim().toLowerCase()));
  if (oldest) matches.reverse();
  matches.sort((a,b) => ((b.date || 0) - (a.date || 0)) * (oldest ? -1 : 1));
  const localMore = matches.length > limit;
  const [hint, setHint] = useState("");
  const [adding, setAdding] = useState(-1);
  const request = useRef<AbortController | null>(null);
  const drag = useRef<AbortController | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const current = artistSearch(name);
  const selected =
    e.selected.length === 1 ? e.selected[0].reference : undefined;
  useEffect(() => {
    field.current?.focus();
    return () => {
      request.current?.abort();
      drag.current?.abort();
    };
  }, []);
  useEffect(() => {
    const button = sentinel.current;
    if (!button || loading || adding >= 0 || (!localMore && (!matches.length || filter || oldest || hint))) return;
    const observer = new IntersectionObserver(entries => {
      if (entries[0]?.isIntersecting) button.click();
    }, {root:button.closest("aside"),rootMargin:"180px"});
    observer.observe(button);
    return () => observer.disconnect();
  }, [localMore, limit, loading, matches.length, adding, filter, oldest, hint, next]);

  async function search(value:string, provider:Source=source, cursor=0) {
    value = value.trim();
    if (!value || adding >= 0) return;
    request.current?.abort();
    const job = (request.current = new AbortController());
    const {handle} = artistSearch(value);
    const query = provider==="museum" ? value.replace(/^@/,"") : handle;

    if (!cursor) {
      setInput(value);
      setName(value);
      setSource(provider);
      setWorks([]);
      setFilter("");
      setLimit(24);
      setOldest(false);
    }
    setNext(0);
    setLoading(false);
    if (!query || location.protocol === "file:") {
      setHint("Try an ArtStation handle or use the links below.");
      return;
    }
    setLoading(true);
    setHint("");
    const page = cursor || 1;
    const sources: Source[] = provider === "museum" ? ["museum"] : ["projects", "feed"];
    try {
      const responses = await Promise.allSettled(sources.map(async channel => {
        const params = new URLSearchParams({artist:query,source:channel,page:String(page)});
        const r = await fetch("/api/artist?" + params,{signal:job.signal});
        if (!r.ok) throw Error();
        const data = await r.json();
        const images: Artwork[] = Array.isArray(data) ? data : data.images;
        return {
          rows: images.map((work,index) => ({...work,index,query,page,source:channel})),
          more: !!data.more
        };
      }));
      if (job.signal.aborted) return;
      const merged = cursor ? [...works] : [];
      const seen = new Set(merged.map(w => artworkId(w.image)));
      let available = false;
      for (const result of responses) {
        if (result.status !== "fulfilled") continue;
        available = true;
        if (result.value.more) setNext(page+1);
        for (const work of result.value.rows) {
          const id = artworkId(work.image);
          if (seen.has(id)) continue;
          seen.add(id);
          merged.push(work);
        }
      }
      setWorks(merged);
      if (!available) {
        if (cursor) setNext(page);
        setHint("Portfolio previews are unavailable. Try another source.");
      } else if (!merged.length) {
        setHint("No previews found. Try another source.");
      } else if (cursor && merged.length === works.length) {
        setHint("No new images on this page.");
      } else if (provider !== "museum" && responses[0].status === "rejected") {
        setHint("Showing " + merged.length + " recent images. Full portfolio unavailable.");
      }
    } finally {
      if(!job.signal.aborted) setLoading(false);
    }
  }
  async function add(work: Result, index: number, point = e.center) {
    if (adding >= 0 || loading || e.busy) return;
    const board = e.board.id,
      page = e.pid;
    const job = (request.current = new AbortController());
    setAdding(index);
    try {
      const params = new URLSearchParams({
        artist: work.query,
        source: work.source,
        page: String(work.page),
        work: String(work.index),
        expected: work.image,
      });
      const r = await fetch("/api/artist?" + params, { signal: job.signal });
      if (!r.ok) throw Error();
      const blob = await r.blob();
      const file = new File([blob], "reference." + blob.type.split("/")[1], {
        type: blob.type,
      });
      if (
        job.signal.aborted ||
        e.board.id !== board ||
        e.pid !== page ||
        !e.ready ||
        e.busy
      )
        return;
      await e.importFiles([file], point, {
        title: work.title,
        source: work.link,
      });
    } catch {
      if (!job.signal.aborted)
        setHint(
          "Could not import this image. Open its source to check availability.",
        );
    } finally {
      if (!job.signal.aborted) setAdding(-1);
    }
  }
  return (
    <aside
      className={s.panel}
      data-popup=""
      aria-label="Artist search"
      onKeyDown={(ev) => {
        ev.stopPropagation();
        if (ev.key === "Escape" && !ev.nativeEvent.isComposing) e.menu("");
      }}
    >
      <header>
        <h2>Artist search</h2>
        <button aria-label="Close artist search" onClick={() => e.menu("")}>
          <X />
        </button>
      </header>
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          void search(input);
        }}
      >
        <input
          ref={field}
          value={input}
          maxLength={100}
          onChange={(ev) => setInput(ev.target.value)}
          placeholder="Artist name or @handle"
          aria-label="Artist name or handle"
          disabled={adding >= 0}
        />
        {name && name===input && (
          <button type="button" aria-label="Favorite artist" aria-pressed={saved.includes(name)}
            onClick={()=>{
              const values=saved.includes(name)?saved.filter(x=>x!==name):[name,...saved];
              setSaved(values);
              try{localStorage.setItem(savedKey,JSON.stringify(values))}catch{setHint("Favorites are available for this session only.")}
            }}>
            <Star fill={saved.includes(name)?"currentColor":"none"} />
          </button>
        )}
        <button
          aria-label="Find artwork"
          disabled={!input.trim() || adding >= 0}
        >
          <Search />
        </button>
      </form>
      <div className={s.tools}>
        <select aria-label="Image source" value={source} disabled={adding>=0} onChange={ev=>{
          const value=ev.target.value as Source;
          setSource(value);
          if(input.trim() || name) void search(input.trim() || name,value);
        }}>
          <option value="feed">ArtStation</option>
          <option value="museum">Art Institute of Chicago</option>
        </select>
        {!!works.length && <select aria-label="Sort loaded images" value={oldest?"old":"new"} onChange={ev=>{setOldest(ev.target.value==="old");setLimit(24)}}>
          <option value="new">Newest first</option><option value="old">Oldest first</option>
        </select>}
      </div>
      {!!saved.length && <div className={s.examples} aria-label="Favorites">
        {saved.map(x=><button key={x} onClick={()=>void search(x)}>{x}</button>)}
      </div>}
      {!name && (
        <>
          <p>
            Search by name, @handle or ArtStation profile URL. Drag artwork onto the canvas or use + to place it in the center.
          </p>
          <div className={s.examples}>
            {["GUWEIZ", "SamDoesArts", "WLOP"].filter(x=>!saved.includes(x)).map((x) => (
              <button key={x} onClick={() => void search(x)}>
                {x}
              </button>
            ))}
          </div>
        </>
      )}
      {name && (
        <>
          {!!works.length && <input className={s.filter} placeholder="Filter loaded titles" aria-label="Filter loaded titles" value={filter} onChange={ev=>{setFilter(ev.target.value);setLimit(24)}} />}
          <p role="status">{loading ? "Loading images…" : hint || (source==="museum"?"Museum matches":"@"+current.handle) + " · " + matches.length + " of " + works.length + " loaded"}</p>
          <div className={s.links}>
            <a href={current.google} target="_blank" rel="noreferrer">
              Google Images <ArrowUpRight />
            </a>
            <a href={current.portfolio} target="_blank" rel="noreferrer">
              ArtStation <ArrowUpRight />
            </a>
          </div>
        </>
      )}
      {selected?.source && (
        <a href={selected.source} target="_blank" rel="noreferrer">
          Selected artwork source <ArrowUpRight />
        </a>
      )}
      {works.length > 0 && (
        <div className={s.gallery}>
          {matches.slice(0,limit).map((work) => (
            <figure key={work.image}>
              <a href={work.link} target="_blank" rel="noreferrer"
                draggable
                onDragStart={ev => {
                  if (loading || adding >= 0 || e.busy || e.walking) {
                    ev.preventDefault();
                    return;
                  }
                  drag.current?.abort();
                  const active = new AbortController();
                  drag.current = active;
                  const board = e.board.id;
                  const page = e.pid;
                  ev.dataTransfer.effectAllowed = "copy";
                  ev.dataTransfer.setData("text/uri-list", work.image);
                  ev.dataTransfer.setData("text/plain", work.image);
                  ev.dataTransfer.setData("application/x-secondbrain-artwork", "1");
                  e.top.addEventListener("drop", event => {
                    if (!event.dataTransfer?.types.includes("application/x-secondbrain-artwork")) return;
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    active.abort();
                    if (board === e.board.id && page === e.pid && !e.walking) {
                      void add(work, works.indexOf(work), e.xy(event));
                    }
                  }, { capture: true, signal: active.signal });
                }}
                onDragEnd={() => drag.current?.abort()}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  draggable={false}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  alt={work.title}
                  decoding="async"
                  src={work.thumb || smallPreview(work.image)}
                  onError={ev=>{
                    const img=ev.currentTarget;
                    if(img.src!==work.image && !img.dataset.retry){
                      img.dataset.retry="1";
                      img.src=work.image;
                    }
                  }}
                />
                <span>{work.title}</span>
              </a>
              <button
                aria-label={"Add " + work.title + " to canvas"}
                disabled={adding >= 0 || loading}
                title="Add high-quality reference to the center"
                onClick={() => void add(work, works.indexOf(work))}
              >
                {adding >= 0 && works[adding] === work ? "…" : <Plus />}
              </button>
            </figure>
          ))}
        </div>
      )}
      {(localMore || next>0) && <button ref={sentinel} className={s.more} disabled={loading||adding>=0}
        onClick={()=>localMore ? setLimit(n=>n+24) : void search(name,source,next)}>
        Load more
      </button>}
      {e.trail.length > 0 && (
        <details>
          <summary>Previously saved references ({e.trail.length})</summary>
          {e.trail.map((item) => (
            <div key={item.id} className={s.archived}>
              <span>
                {item.title}
                {item.note && <small>{item.note}</small>}
                {item.source && (
                  <a href={item.source} target="_blank" rel="noreferrer">
                    Source <ArrowUpRight />
                  </a>
                )}
              </span>
              {!e.trailPlaced(item.id) && (
                <button
                  aria-label={"Place " + item.title}
                  onClick={() => void e.placeTrail(item.id)}
                >
                  <Plus />
                </button>
              )}
            </div>
          ))}
        </details>
      )}
    </aside>
  );
}
