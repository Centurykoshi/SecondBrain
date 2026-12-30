import { useEffect, useState, type FormEvent } from "react";
import { ChevronRight, CornerUpRight, X } from "lucide-react";
import type { Editor } from "../editor/Editor";
import type { Board } from "../editor/model";
import s from "./PortalPanel.module.css";

export function PortalPanel({ e }: { e: Editor }) {
  const [boards, setBoards] = useState<{ id: string; name: string }[]>([]);
  const [target, setTarget] = useState(e.board.id);
  const [board, setBoard] = useState<Board>();
  const [page, setPage] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const origin = e.board.id,
    pid = e.pid,
    repo = e.repo;
  useEffect(() => {
    let active = true;
    repo
      .listBoards()
      .then((rows) => {
        if (active)
          setBoards([
            { id: origin, name: e.board.name },
            ...rows.filter((x) => x.id !== origin),
          ]);
      })
      .catch(() => {
        if (active) setError("Could not list saved papers.");
      });
    return () => {
      active = false;
    };
  }, [e, origin, repo]);
  useEffect(() => {
    let active = true;
    const request =
      target === origin ? Promise.resolve(e.board) : repo.getBoard(target);
    request
      .then((b) => {
        if (!active) return;
        setBoard(b);
        const first = b?.pages.find(
          (p) => !p.deleted && !(b.id === origin && p.id === pid),
        );
        setPage(first?.id || "");
        if (!b) setError("This paper is unavailable.");
      })
      .catch(() => {
        if (active) setError("Could not open paper.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [e, target, origin, pid, repo]);
  const pages = (board?.pages || []).filter(
    (p) => !p.deleted && !(board?.id === origin && p.id === pid),
  );
  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!page || busy) return;
    setBusy(true);
    setError("");
    try {
      await e.createPortal(target, page, label);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create link.");
      setBusy(false);
    }
  }
  return (
    <form
      className={s.portal}
      aria-label="Link a paper"
      onSubmit={submit}
      onKeyDown={(ev) => {
        if (ev.key === "Escape" && !ev.nativeEvent.isComposing && ev.nativeEvent.keyCode !== 229) {
          ev.stopPropagation();
          e.menu("");
        }
      }}
    >
      <header>
        <span>
          <CornerUpRight /> Link a paper
        </span>
        <button
          type="button"
          onClick={() => e.menu("")}
          aria-label="Close link panel"
        >
          <X />
        </button>
      </header>
      <p>
        Place a small paper on your canvas that opens another page or board.
      </p>
      <label>
        Paper
        <select
          aria-label="Linked paper"
          value={target}
          onChange={(ev) => {
            setBoard(undefined);
            setPage("");
            setLoading(true);
            setError("");
            setTarget(ev.target.value);
          }}
        >
          <option value={origin}>
            {boards.find((b) => b.id === origin)?.name || e.board.name} (this
            paper)
          </option>
          {boards
            .filter((b) => b.id !== origin)
            .map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
        </select>
      </label>
      <label>
        Page
        <select
          aria-label="Linked page"
          value={page}
          disabled={loading || !pages.length}
          onChange={(ev) => setPage(ev.target.value)}
        >
          {pages.length ? (
            pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))
          ) : (
            <option value="">
              {loading ? "Loading pages…" : "No other page"}
            </option>
          )}
        </select>
      </label>
      <label>
        Label <small>optional</small>
        <input
          aria-label="Link label"
          maxLength={150}
          value={label}
          onChange={(ev) => setLabel(ev.target.value)}
          placeholder="Name for this linked paper"
        />
      </label>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      <button className={s.create} disabled={busy || !page || loading}>
        Add linked paper <ChevronRight />
      </button>
      <small>
        Double-click the link, or use Open linked paper in Actions. Layout preview is a
        snapshot.
      </small>
    </form>
  );
}
