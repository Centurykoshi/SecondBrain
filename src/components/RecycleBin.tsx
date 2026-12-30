import { useState, useLayoutEffect, useRef, useEffect } from "react";
import {
  Folder,
  FileText,
  Trash2,
  RotateCcw,
  X,
  Search,
  Clock3,
  Layers,
  Check,
} from "lucide-react";
import type { Editor } from "../editor/Editor";
import { retention, type BinEntry, type BinTarget } from "../storage/bin";
import { chrome } from "../editor/appearance";
import s from "./RecycleBin.module.css";

export function RecycleBin({
  e,
  target,
  close,
  changed,
}: {
  e: Editor;
  target?: BinTarget;
  close: () => void;
  changed: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<BinEntry[]>([]);
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [selection, setSelection] = useState(target);
  const [filter, setFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [restored, setRestored] = useState("");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        await e.flush();
        if (e.cloud && !(await e.cloud.sync()))
          throw Error("Connect and sync before changing the Bin.");
        const rows = await e.repo.binItems();
        if (target?.kind === "folder" && e.cloud) {
          const ids = await e.cloud.folderMembers(target.name);
          if (live) setSelection({ ...target, ids });
        }
        if (live) {
          setItems(rows);
          setReady(true);
        }
      } catch (err) {
        if (live)
          setError(
            err instanceof Error ? err.message : "Could not open the Bin.",
          );
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [e, target]);
  async function update(entry?: BinEntry) {
    if (busy || !ready) return;
    setBusy(true);
    setError("");
    try {
      const repo = e.repo,
        original = e.board;
      await e.flush();
      if (
        !e.ready ||
        e.failed ||
        repo.volatile ||
        e.repo !== repo ||
        e.board !== original
      )
        throw Error("Save your work before changing the Bin.");
      if (entry) {
        const next = await repo.restoreBin(entry.key);
        setItems(next);
        changed();
        setRestored(entry.name);
      } else if (selection) {
        const active = selection.ids.includes(e.board.id);
        if (active && e.linkedFile) await e.linkedFile.flush();
        await repo.trash(selection);
        if (active && e.repo === repo && e.board === original) {
          const first = (await repo.listBoards())[0];
          const other = first
            ? await repo.getBoard(first.id).catch(() => undefined)
            : undefined;
          await e.open(other);
          await e.flush();
        }
        changed();
        close();
        e.message("Moved to Bin · Restore within 30 days");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not update the Bin. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  const active = items.filter((it) => it.deleted + retention > now);
  const matches = active
    .filter(
      (it) =>
        (filter === "all" || it.kind === filter) &&
        it.name.toLowerCase().includes(query.toLowerCase().trim()),
    )
    .sort((a, b) => b.deleted - a.deleted);
  const date = (ms: number) =>
    new Date(ms).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const feedback = (
    <>
      {error && <p role="alert">{error}</p>}
      {!ready && !error && <p role="status">Checking papers…</p>}
    </>
  );
  return (
    <dialog
      ref={ref}
      data-dark={e.state.dark}
      className={s.bin + " " + (selection ? s.confirm : s.page)}
      style={chrome(e.prefs, e.state.dark) as React.CSSProperties}
      aria-label={selection ? "Move to Bin" : "Bin"}
      onPointerDown={(ev) => ev.stopPropagation()}
      onKeyDown={(ev) => ev.stopPropagation()}
      onCancel={(ev) => {
        ev.preventDefault();
        if (!busy) close();
      }}
    >
      {selection ? (
        <>
          <h2>
            Move {selection.kind === "folder" ? "folder" : "paper"} to Bin?
          </h2>
          <p>
            <strong>{selection.name}</strong>
            {selection.kind === "folder" && ready && selection.ids.length > 0
              ? " and " +
                selection.ids.length +
                " " +
                (selection.ids.length === 1 ? "paper" : "papers")
              : ""}{" "}
            can be restored for 30 days.
          </p>
          {feedback}
          <footer>
            <button disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              className={s.remove}
              disabled={busy || !ready}
              onClick={() => void update()}
            >
              <Trash2 />
              {busy ? "Moving…" : "Move to Bin"}
            </button>
          </footer>
        </>
      ) : (
        <>
          <header>
            <Trash2 /> Bin
            <button disabled={busy} aria-label="Close bin" onClick={close}>
              <X />
            </button>
          </header>
          <div className={s.layout}>
            <nav aria-label="Filter bin">
              {(
                [
                  ["all", "All items", Layers],
                  ["folder", "Folders", Folder],
                  ["document", "Papers", FileText],
                ] as const
              ).map(([kind, label, Icon]) => (
                <button
                  key={kind}
                  aria-label={label}
                  aria-pressed={kind === filter}
                  onClick={() => setFilter(kind)}
                >
                  <Icon />
                  {label}
                  <span>
                    {kind === "all"
                      ? active.length
                      : active.filter((it) => it.kind === kind).length}
                  </span>
                </button>
              ))}
            </nav>
            <section>
              <div className={s.head}>
                <h2>
                  {filter === "all"
                    ? "Deleted items"
                    : filter === "folder"
                      ? "Deleted folders"
                      : "Deleted papers"}
                </h2>
                <label>
                  <Search />
                  <input
                    type="search"
                    placeholder="Search bin"
                    aria-label="Search bin"
                    value={query}
                    onChange={(ev) => setQuery(ev.target.value)}
                  />
                </label>
              </div>
              <p>Items are permanently deleted after 30 days.</p>
              {feedback}
              {ready && matches.length > 0 && (
                <>
                  <div className={s.columns}>
                    <span>Name</span>
                    <span>Deleted</span>
                    <span>Time left</span>
                    <span />
                  </div>
                  {matches.map((it) => {
                    const days = Math.ceil(
                        (it.deleted + retention - now) / 86400000,
                      ),
                      folder = it.kind === "folder";
                    return (
                      <div key={it.key} className={s.item}>
                        <div className={s.title}>
                          {folder ? (
                            <Folder
                              style={{
                                color: it.tint,
                                fill: it.tint ? it.tint + "28" : undefined,
                              }}
                            />
                          ) : (
                            <FileText />
                          )}
                          <div>
                            <strong title={it.name}>{it.name}</strong>
                            {folder && (
                              <small>
                                {it.ids.length === 0
                                  ? "Empty folder"
                                  : it.ids.length +
                                    " " +
                                    (it.ids.length === 1 ? "paper" : "papers")}
                              </small>
                            )}
                          </div>
                        </div>
                        <time dateTime={new Date(it.deleted).toISOString()}>
                          {date(it.deleted)}
                        </time>
                        <span
                          data-urgent={days <= 3}
                          title={
                            "Permanently deleted " +
                            date(it.deleted + retention)
                          }
                        >
                          <Clock3 />
                          {days === 1 ? "Under 1 day" : days + " days"}
                        </span>
                        <button
                          disabled={busy}
                          aria-label={"Restore " + it.name}
                          onClick={() => void update(it)}
                        >
                          <RotateCcw />
                          Restore
                        </button>
                      </div>
                    );
                  })}
                </>
              )}
              {ready && !matches.length && (
                <div className={s.empty}>
                  {query ? <Search /> : <Trash2 />}
                  <h3>
                    {query
                      ? "No matches"
                      : !active.length
                        ? "The bin is empty"
                        : "No deleted " +
                          (filter === "folder" ? "folders" : "papers")}
                  </h3>
                  {query ? (
                    <button onClick={() => setQuery("")}>Clear search</button>
                  ) : (
                    <span>Deleted items stay here for 30 days.</span>
                  )}
                </div>
              )}
              {restored && (
                <div className={s.saved} role="status">
                  <Check />
                  Restored {restored}
                  <button aria-label="Dismiss" onClick={() => setRestored("")}>
                    <X />
                  </button>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </dialog>
  );
}
