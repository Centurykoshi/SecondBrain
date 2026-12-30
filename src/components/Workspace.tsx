"use client";
import type { Account } from "../storage/cloud";
import { AccountPanel } from "./AccountPanel";
import { useLayoutEffect, useState, useRef } from "react";
import { useStore } from "zustand";
import {
  PanelLeft,
  CornerUpLeft,
  LayoutGrid,
  ChevronRight,
  Undo2,
  Redo2,
  EllipsisVertical,
  MousePointer2,
  Hand,
  Pencil,
  Eraser,
  ArrowUpRight,
  Type,
  StickyNote,
  Image as Picture,
  Highlighter,
  ChevronUp,
  Palette,
} from "lucide-react";
import { WorkspaceSidebar, BoardName } from "./WorkspaceSidebar";
import { MotionConfig } from "motion/react";
import { Editor } from "../editor/Editor";
import { hasStyleContext, Panels, TextEdit } from "./Panels";
import { SavedViewsPanel } from "./SavedViewsPanel";
import { SearchPanel } from "./SearchPanel";
import { StoryboardTransport } from "./Storyboard";
import s from "./Board.module.css";

const tools = [
  ["select", MousePointer2],
  ["hand", Hand],
  ["draw", Pencil],
  ["eraser", Eraser],
  ["arrow", ArrowUpRight],
  ["text", Type],
  ["note", StickyNote],
  ["image", Picture],
  ["highlighter", Highlighter],
  ["more", ChevronUp],
] as const;
export default function Workspace({
  account,
  accountsEnabled = false,
  googleEnabled = false,
  initialGoogleError = false,
}: {
  account?: Account;
  accountsEnabled?: boolean;
  googleEnabled?: boolean;
  initialGoogleError?: boolean;
}) {
  const [e] = useState(() => new Editor(account, accountsEnabled));
  const u = useStore(e.ui);
  const canvas = useRef<HTMLCanvasElement>(null),
    overlay = useRef<HTMLCanvasElement>(null);
  const photos = useRef<HTMLInputElement>(null),
    backup = useRef<HTMLInputElement>(null);
  useLayoutEffect(
    () =>
      e.mount(
        canvas.current!,
        overlay.current!,
        () => photos.current?.click(),
        () => backup.current?.click(),
      ),
    [e],
  );
  const [googleError, setGoogleError] = useState(initialGoogleError);
  const checkedGoogleResult = useRef(false);
  useLayoutEffect(() => {
    if (checkedGoogleResult.current || !e.ready) return;
    checkedGoogleResult.current = true;
    const url = new URL(location.href);
    if (url.searchParams.get("authError") !== "google") return;
    url.searchParams.delete("authError");
    url.searchParams.delete("error");
    url.searchParams.delete("error_description");
    history.replaceState(history.state, "", url.href);
    if (initialGoogleError && accountsEnabled && !e.cloud) e.menu("account");
  }, [e, u.version, accountsEnabled, initialGoogleError]);
  const { tool, popup, zoom, notice, status, dark, sidebar, showStyles } = u;
  const walking = !!e.walking;
  useLayoutEffect(() => {
    e.resizeView();
  }, [e, sidebar, walking]);

  return (
    <MotionConfig reducedMotion={e.reduce ? "always" : "user"}>
      <main
        style={
          {
            "--workspace": e.bg,
            "--blue": e.prefs.accent,
          } as React.CSSProperties
        }
        className={s.board + " " + (dark ? s.dark : "")}
        onPointerDown={(ev) => {
          if (
            !(ev.target as Element).closest(
              "[data-popup],button,canvas,textarea,input,select,aside",
            )
          )
            e.menu("");
        }}
      >
        {sidebar && !walking && <WorkspaceSidebar e={e} />}
        <section
          className={s.surface + " " + (sidebar && !walking ? s.shifted : "")}
          aria-label="Drawing workspace"
        >
          <canvas ref={canvas} aria-label="Board content" className={s.stage} />
          <canvas
            tabIndex={0}
            ref={overlay}
            aria-label="Infinite canvas"
            className={s.stage}
            style={{
              cursor:
                u.space || tool === "hand"
                  ? "grab"
                  : tool === "select"
                    ? "default"
                    : tool === "text"
                      ? "text"
                      : "crosshair",
            }}
          />
          {u.edit && <TextEdit e={e} key={u.edit.id} shape={u.edit} />}
          {walking ? (
            <StoryboardTransport e={e} />
          ) : (
            <>
              <div className={s.top}>
                <button
                  aria-label="Toggle sidebar"
                  aria-expanded={sidebar}
                  title={e.hint("sidebar", "Toggle sidebar")}
                  onClick={() => e.toggleSidebar()}
                >
                  <PanelLeft />
                </button>
                {e.canReturnPortal && (
                  <button
                    aria-label="Back to previous paper view"
                    title={e.hint(
                      "returnPortal",
                      "Back to previous paper view",
                    )}
                    onClick={() => void e.returnPortal()}
                  >
                    <CornerUpLeft />
                  </button>
                )}
                <BoardName e={e} />
                <span className={s.separator}>/</span>
                <button
                  className={s.page}
                  title={e.hint("pages", "Pages")}
                  aria-label="Pages"
                  aria-pressed={popup === "pages"}
                  onClick={() => e.menu("pages")}
                >
                  <span>{e.page.name}</span>
                </button>
                <button
                  aria-label="Actions"
                  title="Object actions"
                  aria-pressed={popup === "actions"}
                  onClick={() => e.menu("actions")}
                >
                  <LayoutGrid />
                </button>
                <button
                  aria-label="Menu"
                  title="Open workspace"
                  aria-expanded={sidebar}
                  onClick={() => e.toggleSidebar()}
                >
                  <EllipsisVertical />
                </button>
                {(e.past.length > 0 || e.future.length > 0 || e.busy > 0) && (
                  <div className={s.history}>
                    <button
                      aria-label="Undo"
                      title={e.hint("undo", "Undo")}
                      disabled={!e.past.length && !e.busy}
                      onClick={() => e.undo()}
                    >
                      <Undo2 />
                    </button>
                    <button
                      aria-label="Redo"
                      title={e.hint("redo", "Redo")}
                      disabled={!e.future.length}
                      onClick={() => e.undo(true)}
                    >
                      <Redo2 />
                    </button>
                  </div>
                )}
              </div>
              <button
                className={s.share + " " + s.blue}
                title="Share from this device"
                onClick={() => e.menu("share")}
              >
                Share
              </button>
              <button
                className={
                  s.toggle +
                  (!hasStyleContext(e) && tool !== "story"
                    ? " " + s.idleToggle
                    : "")
                }
                aria-label="Styles"
                title={e.hint("styles", "Styles")}
                aria-pressed={showStyles}
                onClick={() =>
                  e.ui.setState({ showStyles: !showStyles, popup: "" })
                }
              >
                <Palette />
              </button>
              <div className={s.zoom}>
                <button
                  aria-label="Zoom options"
                  aria-pressed={popup === "zoom"}
                  title="Zoom options"
                  onClick={() => e.menu("zoom")}
                >
                  {+(zoom * 100).toFixed(1)}%<ChevronRight />
                </button>
              </div>
              <nav className={s.tools} aria-label="Tools">
                {tools.map(([id, Icon]) => (
                  <button
                    key={id}
                    aria-label={id}
                    aria-pressed={
                      tool === id ||
                      (id === "more" &&
                        (popup === "more" || !tools.some((t) => t[0] === tool)))
                    }
                    title={e.hint(id, id === "select" ? "Select · drag an empty area to write" : id[0].toUpperCase() + id.slice(1))}
                    onClick={() =>
                      id === "more"
                        ? e.menu("more")
                        : id === "image"
                          ? e.pick()
                          : e.tool(id)
                    }
                  >
                    <Icon />
                  </button>
                ))}
              </nav>
              <button
                aria-label="Help"
                title={e.hint("help", "Keyboard shortcuts")}
                className={s.help}
                onClick={() => e.menu("help")}
              >
                ?
              </button>
              <Panels e={e} />
              {popup === "account" && (
                <AccountPanel
                  e={e}
                  googleEnabled={googleEnabled}
                  googleError={googleError}
                  onGoogleErrorDismiss={() => setGoogleError(false)}
                />
              )}
              {popup === "savedViews" && e.ready && <SavedViewsPanel e={e} />}
              {popup === "searchAll" && e.ready && <SearchPanel e={e} />}
            </>
          )}
          {account && !e.ready && (
            <div className={s.loading}>Opening your workspace…</div>
          )}
          <input
            hidden
            ref={photos}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            onChange={(a) => {
              e.importFiles(Array.from(a.target.files || []));
              a.target.value = "";
            }}
          />
          <input
            hidden
            ref={backup}
            type="file"
            accept=".zip,.paperboard"
            onChange={(a) => {
              const file = a.target.files?.[0];
              if (file) e.restore(file);
              a.target.value = "";
            }}
          />
          {status && (
            <div className={s.status} role="status">
              {status}
            </div>
          )}
          {notice && (
            <div
              role="alert"
              className={s.notice}
              onClick={() => e.message("")}
            >
              {notice}
            </div>
          )}
        </section>
      </main>
    </MotionConfig>
  );
}
