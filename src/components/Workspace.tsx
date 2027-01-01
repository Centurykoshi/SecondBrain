"use client";
import type { Account } from "../storage/cloud";
import { PhotoViewer } from "./PhotoViewer";
import { Voice } from "./Voice";
import { AccountPanel } from "./AccountPanel";
import { useLayoutEffect, useState, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { useStore } from "zustand";
import {
  Copy,
  Maximize2,
  PanelLeft,
  CloudCheck,
  CloudOff,
  HardDrive,
  RefreshCw,
  CircleAlert,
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
import { chrome } from "../editor/appearance";
import { WorkspaceSidebar, BoardName } from "./WorkspaceSidebar";
import { MotionConfig } from "motion/react";
import { commands } from "../editor/shortcuts";
import { Editor, drawingCursor } from "../editor/Editor";
import { hasStyleContext, Panels, TextEdit } from "./Panels";
import { SavedViewsPanel } from "./SavedViewsPanel";
import { SearchPanel } from "./SearchPanel";
import { StoryboardTransport } from "./Storyboard";
import s from "./Board.module.css";

function SaveStatus({ e }: { e: Editor }) {
  const { sync, status, edit } = e.state;
  const failed = !!e.failed || e.repo?.volatile || status === "Unsaved";
  const busy = !e.ready || status === "Saving…" || e.dirty;
  const local = !e.account;
  const label = failed ? "Unsaved" : !e.ready ? "Opening…" : edit ? "Editing" :
    busy ? "Saving…" : local ? "Saved locally" : sync;
  const active = ["Saving…", "Syncing…", "Connecting…", "Opening…"].includes(label);
  const Icon = failed ? CircleAlert : active ? RefreshCw : local || edit ? HardDrive :
    sync === "Synced" ? CloudCheck : CloudOff;
  const hint = failed ? "Changes are unsaved. Use Share to save a backup." :
    local ? "Autosaves on this device" + (e.accountsEnabled ? " · Sign in to sync" : "") :
    "Open account and sync options";
  return (
    <button
      className={s.saveStatus}
      aria-label={label + " · " + hint}
      title={label + " · " + hint}
      onClick={() => {
        if (failed) e.menu("share");
        else if (e.accountsEnabled) e.menu("account");
        else e.message("This workspace saves automatically on this device.");
      }}
    >
      <Icon aria-hidden="true" className={active ? s.syncBusy : undefined} />
      <span aria-live="polite">{label}</span>
    </button>
  );
}

function ZoomValue({ e }: { e: Editor }) {
  const zoom = useStore(e.ui, (state) => state.zoom);
  return <>{+(zoom * 100).toFixed(1)}%</>;
}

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
  liveVoiceEnabled = false,
  accountsEnabled = false,
  deviceMode = false,
  googleEnabled = false,
  initialGoogleError = false,
}: {
  account?: Account;
  liveVoiceEnabled?: boolean;
  accountsEnabled?: boolean;
  deviceMode?: boolean;
  googleEnabled?: boolean;
  initialGoogleError?: boolean;
}) {
  const [e] = useState(() => new Editor(account, accountsEnabled && !deviceMode));
  const u = useStore(
    e.ui,
    useShallow(({ zoom, ...state }) => ({
      ...state,
      editZoom: state.edit || state.popup ? zoom : 0,
    })),
  );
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
  useLayoutEffect(() => {
    let mounted = true;
    void document.fonts.load('24px "Koshi Ink"').then(() => {
      if (mounted) {
        e.layer = undefined;
        e.invalidate();
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, [e]);
  const [googleError, setGoogleError] = useState(initialGoogleError);
  const checkedGoogleResult = useRef(false);
  useLayoutEffect(() => {
    if (checkedGoogleResult.current || !e.ready) return;
    checkedGoogleResult.current = true;
    const url = new URL(location.href);
    if (url.searchParams.has("signedIn")) {
      url.searchParams.delete("signedIn");
      history.replaceState(history.state, "", url.href);
    }
    if (!deviceMode && url.searchParams.has("workspace")) {
      url.searchParams.delete("workspace");
      history.replaceState(history.state, "", url.href);
    }
    if (url.searchParams.get("signin") === "google") {
      url.searchParams.delete("signin");
      history.replaceState(history.state, "", url.href);
      if (accountsEnabled && !e.cloud) e.menu("account");
      return;
    }
    if (url.searchParams.get("authError") !== "google") return;
    url.searchParams.delete("authError");
    url.searchParams.delete("error");
    url.searchParams.delete("error_description");
    history.replaceState(history.state, "", url.href);
    if (initialGoogleError && accountsEnabled && !e.cloud) e.menu("account");
  }, [e, u.version, accountsEnabled, initialGoogleError, deviceMode]);
  const { tool, popup, notice, status, dark, showStyles } = u;
  const focused = u.focusMode && !popup && !showStyles;
  const sidebar = u.sidebar && !focused;
  const walking = !!e.walking;
  const menuFont = e.prefs.fontInMenus ? e.prefs.writingFont ?? "Koshi Ink" : undefined;
  const monolineMenus = menuFont === "Koshi Ink";
  useLayoutEffect(() => {
    e.resizeView();
  }, [e, sidebar, walking]);

  return (
    <MotionConfig reducedMotion={e.reduce ? "always" : "user"}>
      <main
        style={
          {
            ...chrome(e.prefs, dark),
            fontFamily: monolineMenus
              ? '"Koshi Ink", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif'
              : menuFont,
          } as React.CSSProperties
        }
        data-monoline-menus={monolineMenus || undefined}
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
        {sidebar && !walking && <WorkspaceSidebar e={e} deviceMode={deviceMode} />}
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
                      : drawingCursor(tool),
            }}
          />
          {u.edit && <TextEdit e={e} key={u.edit.id} shape={u.edit} />}
          {walking ? (
            <StoryboardTransport e={e} />
          ) : focused ? null : (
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
              <Voice e={e} liveEnabled={liveVoiceEnabled} />
              <SaveStatus e={e} />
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
                  <ZoomValue e={e} />
                  <ChevronRight />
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
                    title={e.hint(
                      id,
                      id === "select"
                        ? "Select · drag an empty area to write"
                        : id[0].toUpperCase() + id.slice(1),
                    )}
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
              {popup === "photoMenu" && e.photoMenu ? (
                <div className={s.photoMenu} data-popup="" role="group" aria-label="Image actions"
                  style={{
                    left: Math.max(6, Math.min(e.photoMenu.x, window.innerWidth - 200)),
                    top: Math.max(6, Math.min(e.photoMenu.y, window.innerHeight - 110)),
                  }}>
                  <button onClick={() => {
                    const photo = e.photoMenu?.photo;
                    e.menu("");
                    e.top.focus({preventScroll:true});
                    if (photo) void e.copyPhoto(photo);
                  }}><Copy/>Copy image</button>
                  <button onClick={() => {
                    const id = e.photoMenu?.photo.asset;
                    if (id) e.viewPhoto(id);
                  }}><Maximize2/>Full view</button>
                </div>
              ) : popup === "photoView" ? (
                <PhotoViewer e={e} asset={e.previewAsset} />
              ) : popup === "palette" ? (
                <CommandPalette e={e} />
              ) : (
                <Panels e={e} />
              )}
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
          {status && (focused || walking || !["Saving…", "Unsaved"].includes(status)) && (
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

function CommandPalette({ e }: { e: Editor }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const choices = commands.filter(([id, label]) => {
    if (
      [
        "palette",
        "pan",
        "holdErase",
        "previousStoryFrame",
        "nextStoryFrame",
        "stopStoryWalk",
        "exportWalk",
      ].includes(id)
    )
      return false;
    if (id === "editText" && !e.canEditSelectedText) return false;
    if (
      id === "followPortal" &&
      !(e.selected.length === 1 && e.selected[0].portal)
    )
      return false;
    if (id === "returnPortal" && !e.canReturnPortal) return false;
    if (id === "startWalk" && !e.walkFrames.length) return false;
    return label.toLowerCase().includes(query.trim().toLowerCase());
  });
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    dialog.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [active, query]);
  function choose(i?: number) {
    dialog.current?.close();
    e.menu("");
    e.top.focus({ preventScroll: true });
    const entry = i === undefined ? undefined : choices[i];
    if (entry) e.runCommand(entry[0], entry[1]);
  }
  return (
    <dialog
      ref={dialog}
      data-popup=""
      aria-label="Command palette"
      onCancel={(ev) => {
        ev.preventDefault();
        choose();
      }}
      style={{
        width: "min(440px,90vw)",
        margin: "12vh auto auto",
        border: 0,
        borderRadius: 16,
        boxShadow: "0 16px 60px #0003",
        padding: 12,
        colorScheme: e.state.dark ? "dark" : "light",
      }}
    >
      <input
        aria-label="Search commands"
        placeholder="Search commands…"
        role="combobox"
        aria-expanded="true"
        aria-controls="command-results"
        aria-activedescendant={choices.length ? "cmd-" + active : undefined}
        style={{
          width: "100%",
          boxSizing: "border-box",
          padding: 12,
          fontSize: 16,
          borderRadius: 8,
        }}
        value={query}
        onChange={(ev) => {
          setQuery(ev.target.value);
          setActive(0);
        }}
        onKeyDown={(ev) => {
          if (!choices.length || ev.nativeEvent.isComposing) return;
          if (ev.key === "Enter") {
            ev.preventDefault();
            choose(active);
          }
          if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
            ev.preventDefault();
            setActive(
              (active + (ev.key === "ArrowDown" ? 1 : -1) + choices.length) %
                choices.length,
            );
          }
        }}
      />
      <div
        id="command-results"
        role="listbox"
        aria-label="Commands"
        style={{ maxHeight: "50vh", overflowY: "auto", marginTop: 8 }}
      >
        {choices.map(([id, label], i) => (
          <button
            id={"cmd-" + i}
            key={id}
            role="option"
            tabIndex={-1}
            aria-selected={active === i}
            onClick={() => choose(i)}
            style={{
              display: "flex",
              width: "100%",
              justifyContent: "space-between",
              padding: 10,
              font: "inherit",
              borderRadius: 8,
              border: 0,
              color: "inherit",
              cursor: "pointer",
              background: active === i ? "#609bff38" : "transparent",
            }}
          >
            {label}
            <small>{e.shortcut(id)}</small>
          </button>
        ))}
      </div>
      {!choices.length && <p>No matching commands</p>}
      <button onClick={() => choose()} style={{ marginTop: 8 }}>
        Close
      </button>
    </dialog>
  );
}
