import { useEffect, useRef, useState } from "react";
import {
  FileText,
  Image as ImageIcon,
  Link2,
  Plus,
  Trash2,
  X,
  Check,
  Inbox,
  GripVertical,
} from "lucide-react";
import type { Editor } from "../editor/Editor";
import {
  normalizeReferenceUrl,
  type Reference,
  type TrailItem,
} from "../editor/model";
import s from "./PaperTrail.module.css";

function SourceLink({ value }: { value?: string }) {
  const url = value && normalizeReferenceUrl(value);
  if (!url) return null;
  return (
    <a
      className={s.source}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      title={url}
    >
      <Link2 aria-hidden="true" />
      {new URL(url).hostname} · Source
    </a>
  );
}
function Thumbnail({ e, item }: { e: Editor; item: TrailItem }) {
  const [media, setMedia] = useState<{ asset: string; url: string }>();
  useEffect(() => {
    let alive = true,
      created: string | undefined;
    if (item.asset)
      void e.repo
        .get(item.asset)
        .then((asset) => {
          if (asset && alive) {
            created = URL.createObjectURL(asset.thumb);
            setMedia({ asset: asset.id, url: created });
          }
        })
        .catch(() => {});
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [e, e.repo, item.asset]);
  return media && media.asset === item.asset ? (
    // Local, user-owned thumbnail. No Next Image optimizer or network request.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={s.thumbnail}
      src={media.url}
      alt={item.title}
      draggable={false}
    />
  ) : null;
}
function ReferenceDetails({ reference }: { reference: Reference }) {
  return (
    <div className={s.details} aria-label="Selected reference details">
      <span>Selected reference</span>
      <strong>{reference.title}</strong>
      {reference.note && <p>{reference.note}</p>}
      <SourceLink value={reference.source} />
    </div>
  );
}
export function PaperTrail({ e }: { e: Editor }) {
  const [draft, setDraft] = useState(false),
    [kind, setKind] = useState<TrailItem["kind"]>("note");
  const [busy, setBusy] = useState(false),
    [placing, setPlacing] = useState("");
  const [error, setError] = useState(""),
    [limit, setLimit] = useState(30);
  const controller = useRef<AbortController | null>(null);
  const openButton = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const board = e.board.id;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, [board]);
  useEffect(() => {
    if (draft) openButton.current?.focus();
  }, [draft]);
  const pending = e.trail.filter((r) => !e.trailPlaced(r.id)).length;
  const closeDraft = () => {
    controller.current?.abort();
    setDraft(false);
    setError("");
    setBusy(false);
  };
  async function capture(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (busy) return;
    const data = new FormData(ev.currentTarget);
    const abort = (controller.current = new AbortController());
    const image = data.get("image");
    setBusy(true);
    setError("");
    try {
      await e.captureTrail(
        {
          kind,
          title: String(data.get("title") ?? ""),
          note: String(data.get("note") ?? ""),
          source: String(data.get("source") ?? ""),
        },
        image instanceof File && image.size ? image : undefined,
        abort.signal,
      );
      if (!abort.signal.aborted && active.current) {
        setDraft(false);
        setKind("note");
      }
    } catch (err) {
      if (!abort.signal.aborted && active.current)
        setError(
          err instanceof Error
            ? err.message
            : "Could not capture this reference.",
        );
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        if (active.current) setBusy(false);
      }
    }
  }
  async function place(id: string) {
    if (placing) return;
    setPlacing(id);
    setError("");
    try {
      const mobile = matchMedia("(max-width: 819px)").matches;
      const placed = await e.placeTrail(
        id,
        mobile ? { x: e.w / 2, y: e.h / 2 } : undefined,
      );
      // The narrow tray would conceal its own result. Return to the canvas only after placement succeeds.
      if (
        placed &&
        mobile &&
        active.current &&
        matchMedia("(max-width: 819px)").matches &&
        e.state.popup === "paperTrail"
      )
        e.menu("");
    } catch (err) {
      if (active.current)
        setError(
          err instanceof Error ? err.message : "Could not place the reference.",
        );
    } finally {
      if (active.current) setPlacing("");
    }
  }
  return (
    <aside
      className={s.panel}
      data-popup=""
      aria-label="Paper Trail"
      onKeyDown={(ev) => {
        ev.stopPropagation();
        if (ev.key === "Escape") {
          ev.preventDefault();
          if (draft) closeDraft();
          else e.menu("");
        }
      }}
    >
      <header className={s.header}>
        <div>
          <h2>
            Paper Trail <small>{pending} waiting</small>
          </h2>
          <p>
            Catch ideas here, then place them on the current paper when ready.
          </p>
        </div>
        <button
          type="button"
          onClick={() => e.menu("")}
          aria-label="Close Paper Trail"
        >
          <X />
        </button>
      </header>
      {e.selected.length === 1 && e.selected[0].reference && (
        <ReferenceDetails reference={e.selected[0].reference} />
      )}
      <div className={s.capture}>
        {draft ? (
          <form onSubmit={capture} className={s.form}>
            <label>
              Type
              <select
                aria-label="Reference type"
                value={kind}
                onChange={(ev) => setKind(ev.target.value as TrailItem["kind"])}
                disabled={busy}
              >
                <option value="note">Thought / text</option>
                <option value="link">Web link</option>
                <option value="image">Local image</option>
              </select>
            </label>
            <label>
              Title
              <input
                ref={openButton}
                name="title"
                placeholder="What do you want to keep?"
                required
                maxLength={120}
                disabled={busy}
              />
            </label>
            <label>
              Your note
              <textarea
                name="note"
                placeholder="Why does this matter?"
                maxLength={4000}
                rows={3}
                disabled={busy}
              />
            </label>
            <label>
              Source {kind !== "link" && "(optional)"}
              <input
                name="source"
                type="url"
                placeholder="https://…"
                maxLength={2048}
                disabled={busy}
                required={kind === "link"}
              />
            </label>
            {kind === "image" && (
              <label>
                Image
                <input
                  type="file"
                  name="image"
                  accept="image/png,image/jpeg,image/webp"
                  required
                  disabled={busy}
                />
              </label>
            )}
            <div className={s.formActions}>
              <button type="button" onClick={closeDraft}>
                {busy ? "Cancel import" : "Cancel"}
              </button>
              <button type="submit" className={s.primary} disabled={busy}>
                {busy ? "Saving…" : "Save to trail"}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className={s.primary + " " + s.create}
            disabled={!e.ready || !!e.failed || e.repo?.volatile}
            onClick={() => {
              setKind("note");
              setError("");
              setDraft(true);
            }}
          >
            <Plus /> Capture reference
          </button>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={s.list}>
        {!e.trail.length && (
          <div className={s.empty}>
            <Inbox aria-hidden="true" />
            <strong>Nothing to sort yet</strong>
            <p>
              Save a thought, link or local image. Your existing board stays
              exactly as it is.
            </p>
          </div>
        )}
        {e.trail.slice(0, limit).map((item) => (
          <article
            key={item.id}
            className={s.card + (e.trailPlaced(item.id) ? " " + s.placed : "")}
            draggable={!e.trailPlaced(item.id) && !placing}
            onDragStart={(event) => {
              if (e.trailPlaced(item.id) || placing) {
                event.preventDefault();
                return;
              }
              event.dataTransfer.setData(
                "application/x-secondbrain-trail",
                item.id,
              );
              event.dataTransfer.effectAllowed = "copy";
            }}
            aria-label={item.title}
          >
            <div className={s.cardTop}>
              <span>
                {item.kind === "image" ? (
                  <ImageIcon />
                ) : item.kind === "link" ? (
                  <Link2 />
                ) : (
                  <FileText />
                )}
                {item.kind === "image"
                  ? "Image"
                  : item.kind === "link"
                    ? "Web link"
                    : "Thought"}
              </span>
              <div className={s.cardActions}>
                {e.trailPlaced(item.id) ? (
                  <span className={s.check} title="Already placed">
                    <Check aria-hidden="true" /> Added
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={!!placing}
                    onClick={() => void place(item.id)}
                    aria-label={"Place " + item.title + " on paper"}
                    title="Place on paper"
                  >
                    <Plus />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => e.removeTrail(item.id)}
                  aria-label={"Remove " + item.title + " from trail"}
                  title="Remove from trail (undoable)"
                >
                  <Trash2 />
                </button>
              </div>
            </div>
            {item.kind === "image" && <Thumbnail e={e} item={item} />}
            <h3>{item.title}</h3>
            {item.note && <p>{item.note}</p>}
            <SourceLink value={item.source} />
            {!e.trailPlaced(item.id) && (
              <small className={s.dragHint}>
                <GripVertical /> Drag to place
              </small>
            )}
          </article>
        ))}
        {e.trail.length > limit && (
          <button type="button" onClick={() => setLimit((n) => n + 30)}>
            Show more references
          </button>
        )}
      </div>
      <footer className={s.footer}>
        References belong to this board, including its editable backup
        {e.account ? " and account sync." : "."}
      </footer>
    </aside>
  );
}
