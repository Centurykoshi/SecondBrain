import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Plus, Search, X } from "lucide-react";
import type { Editor } from "../editor/Editor";
import { artistSearch, type Artwork } from "../features/artistSearch";
import s from "./ArtistSearch.module.css";

export function ArtistSearch({ e }: { e: Editor }) {
  const [input, setInput] = useState("");
  const [name, setName] = useState("");
  const [works, setWorks] = useState<Artwork[]>([]);
  const [hint, setHint] = useState("");
  const [adding, setAdding] = useState(-1);
  const request = useRef<AbortController | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const current = artistSearch(name);
  const selected =
    e.selected.length === 1 ? e.selected[0].reference : undefined;
  useEffect(() => {
    field.current?.focus();
    return () => request.current?.abort();
  }, []);
  async function search(value: string) {
    value = value.trim();
    if (!value || adding >= 0) return;
    request.current?.abort();
    const job = (request.current = new AbortController());
    setInput(value);
    setName(value);
    setWorks([]);
    const { handle } = artistSearch(value);
    if (!handle || location.protocol === "file:") {
      setHint(
        "Open a search below, or try an ArtStation handle on the web app.",
      );
      return;
    }
    setHint("Looking for public projects…");
    try {
      const r = await fetch("/api/artist?artist=" + handle, {
        signal: job.signal,
      });
      if (!r.ok) throw Error();
      const images: Artwork[] = await r.json();
      if (job.signal.aborted) return;
      setWorks(images);
      setHint(
        images.length
          ? "Recent work by @" + handle
          : "No previews found. Check the handle or try Google Images.",
      );
    } catch {
      if (!job.signal.aborted)
        setHint("Portfolio previews are unavailable. Try the links below.");
    }
  }
  async function add(work: Artwork, index: number) {
    if (adding >= 0 || e.busy) return;
    const board = e.board.id,
      page = e.pid;
    const job = (request.current = new AbortController());
    setAdding(index);
    try {
      const params = new URLSearchParams({
        artist: current.handle,
        work: String(index),
        expected: work.image,
      });
      const r = await fetch("/api/artist?" + params, { signal: job.signal });
      if (!r.ok) throw Error();
      const blob = await r.blob();
      if (
        job.signal.aborted ||
        e.board.id !== board ||
        e.pid !== page ||
        !e.ready ||
        e.busy
      )
        return;
      const file = new File(
        [blob],
        current.handle + "." + blob.type.split("/")[1],
        { type: blob.type },
      );
      await e.importFiles([file], e.center, {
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
        <button
          aria-label="Find artwork"
          disabled={!input.trim() || adding >= 0}
        >
          <Search />
        </button>
      </form>
      {!name && (
        <>
          <p>
            Search an ArtStation handle for recent projects, or use Google
            Images for a wider search.
          </p>
          <div className={s.examples}>
            {["GUWEIZ", "SamDoesArts", "WLOP"].map((x) => (
              <button key={x} onClick={() => void search(x)}>
                {x}
              </button>
            ))}
          </div>
        </>
      )}
      {name && (
        <>
          <p role="status">{hint}</p>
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
          {works.map((work, i) => (
            <figure key={work.image}>
              <a href={work.link} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  alt={work.title}
                  src={work.image}
                />
                <span>{work.title}</span>
              </a>
              <button
                aria-label={"Add " + work.title + " to canvas"}
                disabled={adding >= 0}
                onClick={() => void add(work, i)}
              >
                {adding === i ? "…" : <Plus />}
              </button>
            </figure>
          ))}
        </div>
      )}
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
