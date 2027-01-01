import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Star, Plus, Search, X, Images } from "lucide-react";
import type { Editor } from "../editor/Editor";
import { artistSearch, artworkId, smallPreview, type Artwork } from "../features/artistSearch";
import s from "./ArtistSearch.module.css";

type Source = "feed" | "projects" | "topics";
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
  const [source, setSource] = useState<Source>("topics");
  const [filter, setFilter] = useState("");
  const [oldest, setOldest] = useState(false);
  const [limit, setLimit] = useState(24);
  const [loading, setLoading] = useState(false);
  const [next, setNext] = useState(0);
  const sentinel = useRef<HTMLButtonElement>(null);
  const matches = works.filter(w => (w.title + " " + (w.author || "")).toLowerCase().includes(filter.trim().toLowerCase()));
  if (oldest) matches.reverse();
  if (source !== "topics") matches.sort((a,b) => ((b.date || 0) - (a.date || 0)) * (oldest ? -1 : 1));
  const localMore = matches.length > limit;
  const [hint, setHint] = useState("");
  const [adding, setAdding] = useState(-1);
  const request = useRef<AbortController | null>(null);
  const drag = useRef<AbortController | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const current = artistSearch(name);
  const topic = source === "topics";
  const favorite = topic ? "topic:" + name : name;
  const destination = topic
    ? "https://www.artstation.com/search?sort_by=relevance&query=" + encodeURIComponent(name)
    : current.portfolio;
  const panel = useRef<HTMLElement>(null);
  function switchMode(mode: Source) {
    if (mode === source || adding >= 0) return;
    request.current?.abort();
    setSource(mode);
    setName("");
    setWorks([]);
    setHint("");
    setNext(0);
    setLoading(false);
    panel.current?.scrollTo(0,0);
    field.current?.focus();
    field.current?.select();
  }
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
    if (/^@|^https?:\/\/(?:[\w-]+\.)?artstation\.com\//i.test(value)) provider = "feed";
    const {handle} = artistSearch(value);
    const query = provider==="topics" ? value.replace(/^@/,"") : handle;

    if (!cursor) {
      panel.current?.scrollTo(0,0);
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
      setHint("Try an @handle or open ArtStation below.");
      return;
    }
    setLoading(true);
    setHint("");
    const page = cursor || 1;
    const sources: Source[] = provider === "topics" ? ["topics"] : ["projects", "feed"];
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
        setHint(provider === "topics" ? "Search unavailable. Try again or open ArtStation." : "Portfolio previews are unavailable. Check the handle.");
      } else if (!merged.length) {
        setHint("No matches. Try a broader search.");
      } else if (cursor && merged.length === works.length) {
        setHint("No new images on this page.");
      } else if (provider !== "topics" && responses[0].status === "rejected") {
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
      ref={panel}
      className={s.panel}
      data-popup=""
      aria-label="Artist search"
      onKeyDown={(ev) => {
        ev.stopPropagation();
        if (ev.key === "Escape" && !ev.nativeEvent.isComposing) e.menu("");
      }}
    >
      <div className={s.dock}>
      <header>
        <h2><Images aria-hidden/>ArtStation</h2>
        <button aria-label="Close artist search" onClick={() => e.menu("")}>
          <X />
        </button>
      </header>
      <div className={s.tabs} role="group" aria-label="Search mode">
        <button aria-pressed={topic} disabled={adding>=0} onClick={()=>switchMode("topics")}>Artwork</button>
        <button aria-pressed={!topic} disabled={adding>=0} onClick={()=>switchMode("feed")}>Artists</button>
      </div>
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
          placeholder={topic ? "Search games, characters, styles…" : "Artist name or @handle"}
          aria-label={topic ? "Search artwork" : "Artist name or handle"}
          disabled={adding >= 0}
        />
        {name && name===input && (
          <button type="button" aria-label={topic ? "Save topic" : "Favorite artist"} aria-pressed={saved.includes(favorite)}
            onClick={()=>{
              const values=saved.includes(favorite)?saved.filter(x=>x!==favorite):[favorite,...saved];
              setSaved(values);
              try{localStorage.setItem(savedKey,JSON.stringify(values))}catch{setHint("Favorites are available for this session only.")}
            }}>
            <Star fill={saved.includes(favorite)?"currentColor":"none"} />
          </button>
        )}
        <button
          aria-label="Find artwork"
          disabled={!input.trim() || adding >= 0}
        >
          <Search />
        </button>
      </form>
      </div>
      {!name && (
        <>
          {!!saved.length && <>
            <p className={s.label}>Saved</p>
            <div className={s.examples} aria-label="Favorites">
              {saved.map(x => <button key={x} onClick={() => x.startsWith("topic:")
                ? void search(x.slice(6),"topics") : void search(x,"feed")}>
                {x.startsWith("topic:") ? x.slice(6) : x}
              </button>)}
            </div>
          </>}
          {topic && <>
            <p className={s.label}>Explore artwork</p>
            <div className={s.examples}>
              {["Genshin Impact","Character design","Cyberpunk","Fantasy landscapes","Portrait study"].map(x =>
                <button key={x} onClick={() => void search(x,"topics")}>{x}</button>)}
            </div>
          </>}
          <p className={s.label}>Artist portfolios</p>
          <div className={s.examples}>
            {["GUWEIZ","SamDoesArts","WLOP"].filter(x=>!saved.includes(x)).map(x =>
              <button key={x} onClick={() => void search(x,"feed")}>{x}</button>)}
          </div>
          <p className={s.empty}>Drag artwork to the canvas or use <Plus aria-label="plus"/> to place it in the center.</p>
        </>
      )}
      {name && (
        <>
          <div className={s.links}>
            <p role="status">{loading ? "Loading artwork…" : hint || (filter ? matches.length + " of " : "") + works.length + (topic ? " artworks" : " images by @" + current.handle)}</p>
            <a href={destination} target="_blank" rel="noreferrer">Open ArtStation <ArrowUpRight /></a>
          </div>
          {!!works.length && <div className={s.tools}>
            <input className={s.filter} placeholder={topic ? "Filter loaded titles or artists" : "Filter loaded titles"} aria-label="Filter loaded titles" value={filter} onChange={ev=>{setFilter(ev.target.value);setLimit(24)}} />
            {!topic && <select aria-label="Sort loaded images" value={oldest?"old":"new"} onChange={ev=>{setOldest(ev.target.value==="old");setLimit(24)}}>
              <option value="new">Newest first</option><option value="old">Oldest first</option>
            </select>}
          </div>}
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
                <span title={work.title}>{work.title}{work.author && <small>{work.author}</small>}</span>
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
