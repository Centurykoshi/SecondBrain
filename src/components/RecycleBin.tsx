import { useState, useLayoutEffect, useRef, useEffect } from "react";
import { Folder, FileText, Trash2, RotateCcw, X } from "lucide-react";
import type { Editor } from "../editor/Editor";
import { retention, type BinEntry, type BinTarget } from "../storage/bin";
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
        e.message("Restored " + entry.name);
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
  return (
    <dialog
      className={s.bin}
      ref={ref}
      aria-label={selection ? "Move to Bin" : "Bin"}
      data-dark={e.state.dark}
      onPointerDown={(ev) => ev.stopPropagation()}
      onKeyDown={(ev) => ev.stopPropagation()}
      onCancel={(ev) => {
        ev.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <Trash2 size={19} />
        <strong>{selection ? "Move to Bin?" : "Bin"}</strong>
        <button disabled={busy} aria-label="Close bin" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {selection && (
        <div className={s.selection}>
          <strong>{selection.name}</strong>
          {selection.kind === "folder" && ready && (
            <p>
              {selection.ids.length}{" "}
              {selection.ids.length === 1 ? "document" : "documents"} will move
              with this folder.
            </p>
          )}
        </div>
      )}
      <p>
        You can restore items for 30 days before they’re automatically deleted.
      </p>
      {error && <p role="alert">{error}</p>}
      {!ready && !error && <p role="status">Checking papers…</p>}
      {selection ? (
        <footer>
          <button disabled={busy} onClick={close}>
            Cancel
          </button>
          <button
            className={s.remove}
            disabled={busy || !ready}
            onClick={() => void update()}
          >
            {busy ? "Moving…" : "Move to Bin"}
          </button>
        </footer>
      ) : (
        ready &&
        (["folder", "document"] as const).map((kind) => {
          const group = items.filter(
            (item) => item.kind === kind && item.deleted + retention > now,
          );
          return (
            <section key={kind}>
              <h3>
                {kind === "folder" ? <Folder size={16} /> : <FileText size={16} />}
                {kind === "folder" ? "Folders" : "Documents"}
                <span>{group.length}</span>
              </h3>
              {!group.length && (
                <p>No deleted {kind === "folder" ? "folders" : "documents"}</p>
              )}
              {group.map((item) => {
                const expiry = new Date(item.deleted + retention);
                return (
                  <div className={s.item} key={item.key}>
                    {kind === "folder" ? (
                      <Folder size={18} color={item.tint} />
                    ) : (
                      <FileText size={18} />
                    )}
                    <div>
                      <strong>{item.name}</strong>
                      <small title={"Deletes " + expiry.toLocaleString()}>
                        {kind === "folder"
                          ? item.ids.length + " inside · "
                          : ""}
                        {Math.ceil((item.deleted + retention - now) / 86400000) === 1
                          ? "Less than a day left"
                          : Math.ceil((item.deleted + retention - now) / 86400000) + " days left"}{" · "}
                        {expiry.toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </small>
                    </div>
                    <button
                      disabled={busy}
                      aria-label={"Restore " + item.name}
                      onClick={() => void update(item)}
                    >
                      <RotateCcw size={14} />
                      Restore
                    </button>
                  </div>
                );
              })}
            </section>
          );
        })
      )}
    </dialog>
  );
}
