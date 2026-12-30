import { AccountButton } from "./AccountPanel";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  PanelsLeftBottom,
  Search,
  SquarePen,
  Settings,
  FolderOpen,
  ImagePlus,
  Archive,
  ChevronDown,
  X,
  Keyboard,
  HardDrive,
  ChevronsUpDown,
  PencilLine,
  SlidersHorizontal,
} from "lucide-react";
import { newBoard } from "../editor/model";
import type { Editor } from "../editor/Editor";
import s from "./Board.module.css";

type Props = { e: Editor };
type Row = { name: string; id: string; updated: number };
function bucket(t: number) {
  if (!t) return "Earlier";
  const d = new Date(),
    yesterday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
  if (t >= d.setHours(0, 0, 0, 0)) return "Today";
  if (t >= yesterday.getTime()) return "Yesterday";
  return "Earlier";
}

export function BoardName({ e }: Props) {
  const [edit, setEdit] = useState(false);
  if (edit)
    return (
      <input
        aria-label="Board name"
        className={s.titleField}
        autoFocus
        defaultValue={e.board.name}
        maxLength={150}
        onFocus={(ev) => ev.target.select()}
        onKeyDown={(ev) => {
          if (ev.key === "Enter") ev.currentTarget.blur();
          if (ev.key === "Escape") {
            ev.stopPropagation();
            ev.currentTarget.value = e.board.name;
            ev.currentTarget.blur();
          }
        }}
        onBlur={(ev) => {
          e.renameBoard(ev.target.value);
          setEdit(false);
        }}
      />
    );
  return (
    <button
      className={s.boardName}
      aria-label="Rename board"
      title={e.board.name + " · Rename"}
      onClick={() => setEdit(true)}
    >
      <span>{e.board.name}</span>
    </button>
  );
}

export function WorkspaceSidebar({ e }: Props) {
  const [rows, setRows] = useState<Row[]>([]),
    [query, filter] = useState(""),
    [mode, setMode] = useState<"browse" | "search" | "new" | "manage">(
      "browse",
    ),
    [collapsed, fold] = useState(false);
  const [busy, markBusy] = useState(false);
  const [opened] = useState(() => Date.now());
  const sync = e.state.sync;
  const id = e.board.id,
    name = e.board.name;
  useEffect(() => {
    let live = true;
    void e
      .flush()
      .then(() => e.repo.listBoards())
      .then((saved) => {
        if (live) setRows(saved);
      })
      .catch(() => {
        if (live) e.message("This browser cannot list saved boards.");
      });
    return () => {
      live = false;
    };
  }, [e, id, name, sync]);
  const items = [
    { id, name, updated: opened },
    ...rows.filter((r) => r.id !== id),
  ].filter(
    (r) =>
      mode !== "search" ||
      r.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const mobile = () => matchMedia("(max-width: 819px)").matches;
  function closeSmall() {
    if (mobile()) e.toggleSidebar(false);
  }
  function menu(k: string) {
    closeSmall();
    e.menu(k);
  }
  async function switchTo(key?: string, title?: string) {
    if (busy || !e.ready) return;
    if (key === id) {
      closeSmall();
      setMode("browse");
      return;
    }
    markBusy(true);
    try {
      await e.flush();
      if (e.failed || e.repo.volatile) {
        e.message(
          "Save a backup before switching. This board has unsaved changes.",
        );
        return;
      }
      const board = key ? await e.repo.getBoard(key) : newBoard(title);
      if (!board) throw Error("Board unavailable");
      await e.open(board);
      await e.flush();
      setMode("browse");
      filter("");
      fold(false);
      closeSmall();
    } catch {
      e.message("Could not open that board. Check local storage.");
    } finally {
      markBusy(false);
    }
  }
  const make = () => {
    setMode("new");
    fold(false);
  };
  return (
    <>
      <button
        className={s.scrim}
        onClick={() => e.toggleSidebar(false)}
        aria-label="Dismiss workspace"
      />
      <motion.aside
        aria-label="Workspace sidebar"
        data-popup=""
        className={s.sidebar}
        initial={{ x: -48, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: e.reduce ? 0 : 0.16, ease: "easeOut" }}
        onKeyDown={(ev) => {
          if (ev.key === "Escape" && mode !== "browse") {
            ev.stopPropagation();
            setMode("browse");
            filter("");
          }
        }}
      >
        <div className={s.brandLine}>
          <span className={s.logo}>
            <PanelsLeftBottom />
          </span>
          <strong>Second Brain</strong>
          <button onClick={make} aria-label="Create board" title="Create board">
            <SquarePen />
          </button>
          <button
            className={s.closeRail}
            aria-label="Close sidebar"
            onClick={() => e.toggleSidebar(false)}
          >
            <X />
          </button>
        </div>
        <button
          className={s.workspaceLabel}
          aria-expanded={!collapsed}
          onClick={() => fold(!collapsed)}
        >
          My workspace <ChevronsUpDown />
        </button>
        <div className={s.rule} />
        <div className={s.railTools}>
          {mode === "search" ? (
            <div className={s.find}>
              <Search />
              <input
                autoFocus
                type="search"
                value={query}
                placeholder="Search boards"
                aria-label="Search boards"
                onChange={(ev) => filter(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" && items[0])
                    void switchTo(items[0].id);
                }}
              />
              <button
                aria-label="Close search"
                onClick={() => {
                  setMode("browse");
                  filter("");
                }}
              >
                <X />
              </button>
            </div>
          ) : (
            <button
              onClick={() => {
                setMode("search");
                fold(false);
              }}
            >
              <Search />
              Search…
            </button>
          )}
          <button onClick={make}>
            <SquarePen />
            New file
          </button>
          {mode === "new" && (
            <form
              className={s.newFile}
              onSubmit={(ev) => {
                ev.preventDefault();
                const val = String(
                  new FormData(ev.currentTarget).get("name"),
                ).trim();
                if (val) void switchTo(undefined, val);
              }}
            >
              <input
                name="name"
                aria-label="New board name"
                placeholder="Board name"
                autoFocus
                required
                maxLength={150}
              />
              <button className={s.blue} type="submit">
                Create
              </button>
              <button
                type="button"
                aria-label="Cancel new board"
                onClick={() => setMode("browse")}
              >
                <X />
              </button>
            </form>
          )}
          <button
            aria-expanded={mode === "manage"}
            onClick={() => setMode(mode === "manage" ? "browse" : "manage")}
          >
            <SlidersHorizontal />
            Manage <ChevronDown className={s.trailing} />
          </button>
          {mode === "manage" && (
            <div className={s.management}>
              <button
                onClick={() => {
                  closeSmall();
                  e.pick();
                }}
              >
                <ImagePlus />
                Import images
              </button>
              <button
                onClick={() => {
                  closeSmall();
                  e.pickBackup();
                }}
              >
                <FolderOpen />
                Restore backup
              </button>
              <button onClick={() => void e.backup()}>
                <Archive />
                Save backup
              </button>
              <button onClick={() => menu("actions")}>
                <PencilLine />
                Object actions
              </button>
            </div>
          )}
        </div>
        <div className={s.rule} />
        <div className={s.files} aria-label="Recent boards">
          {!collapsed &&
            items.map((b, i) => (
              <div key={b.id}>
                {(!i || bucket(items[i - 1].updated) !== bucket(b.updated)) && (
                  <h3>{bucket(b.updated)}</h3>
                )}
                <button
                  aria-current={b.id === id ? "page" : undefined}
                  title={b.name}
                  onClick={() => void switchTo(b.id)}
                >
                  <span>{b.name}</span>
                </button>
              </div>
            ))}
          {!collapsed && !items.length && <p>No matching boards</p>}
        </div>
        <div className={s.rule} />
        <footer>
          <button aria-label="Settings" onClick={() => menu("settings")}>
            <Settings />
            Settings
          </button>
          <button onClick={() => menu("help")}>
            <Keyboard />
            Keyboard shortcuts
          </button>
          {e.accountsEnabled ? (
            <AccountButton e={e} />
          ) : (
            <div className={s.localLine}>
              <HardDrive />
              {e.failed ? "Unsaved changes" : "On this device"}
            </div>
          )}
        </footer>
      </motion.aside>
    </>
  );
}
