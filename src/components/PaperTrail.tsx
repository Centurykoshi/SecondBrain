import { Fragment, useEffect, useRef, useState } from "react";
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
  ClipboardPaste,
  Pencil,
} from "lucide-react";
import type { Editor } from "../editor/Editor";
import {
  normalizeReferenceUrl,
  type Reference,
  type TrailItem,
} from "../editor/model";
import {
  fromClipboard,
  fromTransfer,
  quickCapture,
  imageLabel,
  linkLabel,
  type QuickPayload,
} from "../features/trailCapture";
import s from "./PaperTrail.module.css";

const editable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  !!target.closest("input,select,textarea,[contenteditable=true]");
const supportedTransfer = (data: DataTransfer) =>
  data.files.length > 0 ||
  Array.from(data.types).some((t) =>
    [
      "Files",
      "text/plain",
      "text/uri-list",
      "text/html",
      "application/x-secondbrain-trail",
    ].includes(t),
  );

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
  const [editing, setEditing] = useState<TrailItem>(),
    [dragging, setDragging] = useState(false),
    [feedback, setFeedback] = useState("");
  const quickTarget = useRef<HTMLDivElement>(null);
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
  }, [draft, editing?.id]);
  useEffect(() => {
    quickTarget.current?.focus({ preventScroll: true });
  }, [board]);
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState<string[]>([]);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = e.trail.filter((item) => {
    const value = [item.title, item.note, item.source, item.kind]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => value.includes(term));
  });
  const selected = new Set(checked);
  const grid = e.trail.filter(
    (item) => selected.has(item.id) && !e.trailPlaced(item.id),
  );
  const date = (item: TrailItem) =>
    new Date(item.created).toLocaleDateString(undefined, {
      dateStyle: "medium",
    });
  async function arrange() {
    if (placing || busy) return;
    setPlacing("grid");
    setError("");
    try {
      if (
        !(await e.placeTrailGrid(grid.map((item) => item.id))) &&
        active.current
      )
        setError(
          "Could not place the selection. Check your references and retry.",
        );
    } catch {
      if (active.current) setError("Could not read the selected references.");
    } finally {
      if (active.current) setPlacing("");
    }
  }
  const pending = e.trail.filter((r) => !e.trailPlaced(r.id)).length;
  const closeDraft = () => {
    controller.current?.abort();
    setDraft(false);
    setEditing(undefined);
    setError("");
    setBusy(false);
  };
  async function quick(load: () => QuickPayload | Promise<QuickPayload>) {
    if (!e.ready || e.failed || e.repo?.volatile) return;
    if (controller.current || busy) {
      setError("Finish the current capture first.");
      return;
    }
    const abort = (controller.current = new AbortController());
    const expectedBoard = e.board.id,
      repo = e.repo;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const batch = quickCapture(await load());
      let saved = 0;
      const failures: string[] = [];
      for (const entry of batch.entries) {
        if (
          abort.signal.aborted ||
          !active.current ||
          e.board.id !== expectedBoard ||
          e.repo !== repo
        )
          break;
        try {
          await e.captureTrail(entry.input, entry.file, abort.signal);
          saved++;
        } catch (err) {
          if (!abort.signal.aborted)
            failures.push(
              err instanceof Error ? err.message : "Could not save reference.",
            );
        }
      }
      if (
        !abort.signal.aborted &&
        active.current &&
        e.board.id === expectedBoard &&
        e.repo === repo
      ) {
        if (saved)
          setFeedback(
            saved === 1
              ? "Added to Paper Trail."
              : "Added " + saved + " references.",
          );
        if (batch.warning)
          setFeedback((v) => [v, batch.warning].filter(Boolean).join(" "));
        if (failures.length) setError(Array.from(new Set(failures)).join(" "));
      }
    } catch (err) {
      if (!abort.signal.aborted && active.current)
        setError(
          err instanceof Error
            ? err.message
            : "Could not capture clipboard contents.",
        );
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        if (active.current) setBusy(false);
      }
    }
  }
  async function capture(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (busy || controller.current) return;
    const data = new FormData(ev.currentTarget);
    const abort = (controller.current = new AbortController());
    const image = data.get("image");
    const file = image instanceof File && image.size ? image : undefined;
    const source = String(data.get("source") ?? "");
    const note = String(data.get("note") ?? "");
    const title =
      String(data.get("title") ?? "").trim() ||
      editing?.title ||
      (file
        ? imageLabel(file.name)
        : source.trim()
          ? linkLabel(source)
          : "Thought");
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      if (editing) e.editTrail(editing.id, { title, note, source });
      else {
        if (
          kind === "note" &&
          !String(data.get("title") ?? "").trim() &&
          !note.trim() &&
          !source.trim()
        )
          throw Error("Paste a thought or add some text.");
        await e.captureTrail({ kind, title, note, source }, file, abort.signal);
      }
      if (!abort.signal.aborted && active.current) {
        setDraft(false);
        setEditing(undefined);
        setKind("note");
        setFeedback(
          editing ? "Reference details updated." : "Added to Paper Trail.",
        );
      }
    } catch (err) {
      if (!abort.signal.aborted && active.current)
        setError(
          err instanceof Error ? err.message : "Could not save reference.",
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
      onPaste={(ev) => {
        if (editable(ev.target) || !supportedTransfer(ev.clipboardData)) return;
        ev.preventDefault();
        ev.stopPropagation();
        try {
          const payload = fromTransfer(ev.clipboardData);
          void quick(() => payload);
        } catch {
          setError("Clipboard data could not be read. Try pasting again.");
        }
      }}
      onDragOver={(ev) => {
        if (editable(ev.target) || !supportedTransfer(ev.dataTransfer)) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(ev) => {
        if (
          !(ev.relatedTarget instanceof Node) ||
          !ev.currentTarget.contains(ev.relatedTarget)
        )
          setDragging(false);
      }}
      onDrop={(ev) => {
        setDragging(false);
        if (editable(ev.target) || !supportedTransfer(ev.dataTransfer)) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.dataTransfer.types.includes("application/x-secondbrain-trail"))
          return;
        try {
          const payload = fromTransfer(ev.dataTransfer);
          void quick(() => payload);
        } catch {
          setError(
            "Drop data could not be read. Try dropping a local image file.",
          );
        }
      }}
      onKeyDown={(ev) => {
        ev.stopPropagation();
        if (ev.nativeEvent.isComposing || ev.nativeEvent.keyCode === 229)
          return;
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
          <p>Drop or paste ideas now. Add context when you want.</p>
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
        <div
          ref={quickTarget}
          tabIndex={0}
          role="region"
          aria-label="Paste or drop a reference"
          className={s.dropTarget + (dragging ? " " + s.dragging : "")}
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) quickTarget.current?.focus();
          }}
        >
          <div className={s.quickTitle}>
            <ClipboardPaste aria-hidden="true" /> Paste or drop here
          </div>
          <small>Images, text or links · Ctrl/⌘+V</small>
          <div className={s.quickActions}>
            <button
              type="button"
              className={s.primary}
              onClick={() => void quick(fromClipboard)}
              disabled={busy || !e.ready || !!e.failed || e.repo?.volatile}
            >
              Paste
            </button>
            {!draft && (
              <button
                type="button"
                disabled={busy || !e.ready || !!e.failed || e.repo?.volatile}
                onClick={() => {
                  setKind("note");
                  setError("");
                  setEditing(undefined);
                  setDraft(true);
                }}
              >
                Add details
              </button>
            )}
            {busy && !draft && (
              <button type="button" onClick={() => controller.current?.abort()}>
                Cancel
              </button>
            )}
          </div>
        </div>
        {draft ? (
          <form
            key={editing?.id || "new"}
            onSubmit={capture}
            className={s.form}
          >
            {editing && (
              <small>Edit capture details (placed artwork is unchanged)</small>
            )}
            {!editing && (
              <label>
                Type
                <select
                  aria-label="Reference type"
                  value={kind}
                  onChange={(ev) =>
                    setKind(ev.target.value as TrailItem["kind"])
                  }
                  disabled={busy}
                >
                  <option value="note">Thought / text</option>
                  <option value="link">Web link</option>
                  <option value="image">Local image</option>
                </select>
              </label>
            )}
            <label>
              Title
              <input
                ref={openButton}
                name="title"
                placeholder="Optional label"
                defaultValue={editing?.title ?? ""}
                maxLength={120}
                disabled={busy}
              />
            </label>
            <label>
              Your note
              <textarea
                name="note"
                placeholder="Optional context"
                defaultValue={editing?.note ?? ""}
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
                defaultValue={editing?.source ?? ""}
                maxLength={2048}
                disabled={busy}
                required={kind === "link"}
              />
            </label>
            {kind === "image" && !editing && (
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
                {busy ? "Saving…" : editing ? "Save details" : "Save to trail"}
              </button>
            </div>
          </form>
        ) : null}
        {busy && !draft && (
          <p className={s.feedback} role="status">
            Adding references…
          </p>
        )}
        {feedback && (
          <p className={s.feedback} role="status">
            {feedback}
          </p>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={s.list}>
        {!!e.trail.length && (
          <div className={s.form}>
            <input
              type="search"
              aria-label="Search references"
              placeholder="Search references…"
              value={query}
              onChange={(ev) => {
                setQuery(ev.target.value);
                setLimit(30);
              }}
            />
            {!!grid.length && (
              <div className={s.formActions}>
                <button onClick={() => setChecked([])}>Clear</button>
                <button
                  className={s.primary}
                  disabled={busy || !!placing || grid.length < 2}
                  onClick={() => void arrange()}
                >
                  Place grid ({grid.length})
                </button>
              </div>
            )}
            {!matches.length && <small>No matching references</small>}
          </div>
        )}
        {!e.trail.length && (
          <div className={s.empty}>
            <Inbox aria-hidden="true" />
            <strong>Nothing to sort yet</strong>
            <p>
              Paste a thought, drop an image, or keep a link. Add details
              whenever you need.
            </p>
          </div>
        )}
        {matches.slice(0, limit).map((item, i) => (
          <Fragment key={item.id}>
            {(!i || date(item) !== date(matches[i - 1])) && (
              <strong>{date(item)}</strong>
            )}
            <article
              className={
                s.card + (e.trailPlaced(item.id) ? " " + s.placed : "")
              }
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
                  {!e.trailPlaced(item.id) && (
                    <input
                      type="checkbox"
                      checked={selected.has(item.id)}
                      aria-label={"Select " + item.title}
                      disabled={!!placing}
                      onChange={() =>
                        setChecked((old) =>
                          old.includes(item.id)
                            ? old.filter((id) => id !== item.id)
                            : [...old, item.id],
                        )
                      }
                    />
                  )}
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
                    disabled={busy}
                    aria-label={"Edit " + item.title + " details"}
                    title="Edit details"
                    onClick={() => {
                      setEditing(item);
                      setKind(item.kind);
                      setError("");
                      setFeedback("");
                      setDraft(true);
                    }}
                  >
                    <Pencil />
                  </button>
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
          </Fragment>
        ))}
        {matches.length > limit && (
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
