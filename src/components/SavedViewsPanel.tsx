"use client";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Crosshair, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Editor } from "../editor/Editor";
import {
  addSavedView,
  readSavedViews,
  renameSavedView,
  removeSavedView,
  jumpToView,
  overviewLayout,
  mapToWorld,
  MAP_WIDTH,
  MAP_HEIGHT,
  type SavedView,
} from "../features/savedViews";
import s from "./SavedViewsPanel.module.css";

export function SavedViewsPanel({ e }: { e: Editor }) {
  const dialog = useRef<HTMLDialogElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const label = useRef<HTMLInputElement>(null);
  const editInput = useRef<HTMLInputElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const pending = useRef(false),
    moved = useRef(false);
  const [rows, setRows] = useState<SavedView[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState("");
  const [draft, setDraft] = useState("");
  const board = e.board.id,
    repo = e.repo,
    { x: vx, y: vy, w: vw, h: vh } = e.viewport;
  const viewport = useMemo(
    () => ({ x: vx, y: vy, w: vw, h: vh }),
    [vx, vy, vw, vh],
  );

  useLayoutEffect(() => {
    const d = dialog.current!;
    restore.current = document.activeElement as HTMLElement | null;
    d.showModal();
    label.current?.focus();
    return () => {
      d.close();
      if (!moved.current && restore.current?.isConnected)
        restore.current.focus();
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    void readSavedViews(repo, board)
      .then((r) => {
        if (!cancelled) {
          setRows(r);
          setLoaded(true);
        }
      })
      .catch((err) => {
        if (!cancelled)
          setError(
            err instanceof Error ? err.message : "Could not load saved views.",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [repo, board]);
  useLayoutEffect(() => {
    if (renaming) {
      editInput.current?.focus();
      editInput.current?.select();
    }
  }, [renaming]);
  const page = e.pid,
    shapes = e.shapes;
  const map = useMemo(
    () => overviewLayout(shapes, viewport),
    [shapes, viewport],
  );
  useLayoutEffect(() => {
    const c = canvas.current,
      ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const style = getComputedStyle(c);
    ctx.clearRect(0, 0, MAP_WIDTH, MAP_HEIGHT);
    const x = (v: number) => map.offsetX + (v - map.x) * map.scale,
      y = (v: number) => map.offsetY + (v - map.y) * map.scale;
    ctx.fillStyle = style.getPropertyValue("--muted").trim() || "#777";
    ctx.globalAlpha = 0.4;
    for (const r of map.marks)
      ctx.fillRect(
        x(r.x),
        y(r.y),
        Math.max(1, r.w * map.scale),
        Math.max(1, r.h * map.scale),
      );
    ctx.globalAlpha = 1;
    ctx.strokeStyle = style.getPropertyValue("--blue").trim() || "#2d75e5";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      x(viewport.x),
      y(viewport.y),
      Math.max(2, viewport.w * map.scale),
      Math.max(2, viewport.h * map.scale),
    );
  }, [map, viewport, e.prefs.accent, e.state.dark]);

  async function mutate(op: () => Promise<SavedView[]>, done?: () => void) {
    if (!loaded || pending.current || e.repo !== repo || e.board.id !== board)
      return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await op();
      if (e.repo !== repo || e.board.id !== board) return;
      setRows(next);
      done?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save this view.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function close() {
    if (!pending.current) e.menu("");
  }
  function go(view: Pick<SavedView, "page" | "x" | "y" | "zoom">) {
    if (pending.current) return;
    try {
      moved.current = true;
      jumpToView(e, view);
    } catch (err) {
      moved.current = false;
      setError(
        err instanceof Error ? err.message : "Could not open this view.",
      );
    }
  }
  return (
    <dialog
      ref={dialog}
      data-popup=""
      className={s.dialog}
      aria-labelledby="saved-views-title"
      onCancel={(ev) => {
        ev.preventDefault();
        close();
      }}
      onKeyDown={(ev) => {
        ev.stopPropagation();
        if (ev.key === "Escape") {
          ev.preventDefault();
          if (renaming) setRenaming("");
          else close();
        }
      }}
      onPointerDown={(ev) => {
        if (ev.target !== ev.currentTarget) return;
        const r = ev.currentTarget.getBoundingClientRect();
        if (
          ev.clientX < r.left ||
          ev.clientX > r.right ||
          ev.clientY < r.top ||
          ev.clientY > r.bottom
        )
          close();
      }}
    >
      <header className={s.header}>
        <h2 id="saved-views-title">Map & saved views</h2>
        <button
          type="button"
          aria-label="Close saved views"
          disabled={busy}
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className={s.body}>
        <div className={s.mapHeader}>
          <span>{e.page.name}</span>
          <small>Click the map to jump</small>
        </div>
        <button
          className={s.map}
          type="button"
          aria-label="Navigate the page overview"
          disabled={busy}
          onClick={(ev) => {
            const r = ev.currentTarget.getBoundingClientRect();
            const point =
              ev.detail === 0
                ? { x: map.x + map.w / 2, y: map.y + map.h / 2 }
                : mapToWorld(
                    map,
                    ((ev.clientX - r.left) * MAP_WIDTH) / r.width,
                    ((ev.clientY - r.top) * MAP_HEIGHT) / r.height,
                  );
            go({ page, ...point, zoom: e.cam.zoom });
          }}
        >
          <canvas
            ref={canvas}
            width={MAP_WIDTH}
            height={MAP_HEIGHT}
            aria-hidden="true"
          />
        </button>
        <p className={s.mapHint}>
          <Crosshair aria-hidden="true" />{" "}
          {map.count
            ? `${map.count} objects · current viewport outlined`
            : "Empty page · current viewport outlined"}
        </p>
        <form
          className={s.add}
          onSubmit={(ev) => {
            ev.preventDefault();
            void mutate(
              () => addSavedView(repo, board, page, viewport, e.cam.zoom, name),
              () => setName(""),
            );
          }}
        >
          <input
            ref={label}
            maxLength={80}
            placeholder="Name this view (optional)"
            aria-label="Name this view"
            value={name}
            disabled={!loaded || busy}
            onChange={(ev) => setName(ev.target.value)}
          />
          <button type="submit" disabled={!loaded || busy}>
            <Plus aria-hidden="true" />
            Save view
          </button>
        </form>
        {error && (
          <p role="alert" className={s.info}>
            {error}
          </p>
        )}
        {!loaded && !error && (
          <p role="status" className={s.info}>
            Loading saved views…
          </p>
        )}
        {loaded && !rows.length && (
          <p className={s.empty}>
            Save a spot on your canvas and return to it whenever you need.
          </p>
        )}
        <ul className={s.rows} aria-label="Saved views">
          {rows.map((view) => {
            const target = e.board.pages.find((p) => p.id === view.page);
            const unavailable = !target || target.deleted;
            return (
              <li className={s.row} key={view.id}>
                {renaming === view.id ? (
                  <form
                    className={s.rename}
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      void mutate(
                        () => renameSavedView(repo, board, view.id, draft),
                        () => setRenaming(""),
                      );
                    }}
                  >
                    <input
                      ref={editInput}
                      maxLength={80}
                      aria-label="Rename saved view"
                      value={draft}
                      disabled={busy}
                      onChange={(ev) => setDraft(ev.target.value)}
                    />
                    <button type="submit" disabled={busy}>
                      Save
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      className={s.view}
                      type="button"
                      disabled={unavailable || busy}
                      onClick={() => go(view)}
                    >
                      <Bookmark aria-hidden="true" />
                      <span>
                        <strong>{view.name}</strong>
                        <small>
                          {unavailable
                            ? "Page is in the trash"
                            : `${target.name} · ${+(view.zoom * 100).toFixed(1)}%`}
                        </small>
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={"Rename " + view.name}
                      disabled={busy}
                      onClick={() => {
                        setError("");
                        setRenaming(view.id);
                        setDraft(view.name);
                      }}
                    >
                      <Pencil />
                    </button>
                    <button
                      type="button"
                      aria-label={"Remove " + view.name}
                      disabled={busy}
                      onClick={() =>
                        void mutate(() => removeSavedView(repo, board, view.id))
                      }
                    >
                      <Trash2 />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <footer className={s.footer}>
        Saved views stay on this device, separate from board backups and sync.
      </footer>
    </dialog>
  );
}
