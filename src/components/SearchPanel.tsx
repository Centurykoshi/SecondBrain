"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronRight,
  File,
  Files,
  Folder,
  Search,
  StickyNote,
  Type,
  X,
} from "lucide-react";
import type { Editor } from "../editor/Editor";
import {
  findWorkspace,
  WorkspaceSearchIndex,
  openSearchResult,
  type SearchKind,
  type SearchResponse,
  type SearchResult,
} from "../features/workspaceSearch";
import s from "./SearchPanel.module.css";

const icons = {
  project: Folder,
  paper: File,
  page: Files,
  note: StickyNote,
  text: Type,
};
const label: Record<SearchKind, string> = {
  project: "Project",
  paper: "Paper",
  page: "Page",
  note: "Note",
  text: "Text",
};
const empty: SearchResponse = { results: [], total: 0, partial: false };

// The workspace owns the cache. Closing the panel discards the query only.
const indexes = new WeakMap<Editor, WorkspaceSearchIndex>();
function workspaceIndex(editor: Editor) {
  let index = indexes.get(editor);
  if (!index) indexes.set(editor, index = new WorkspaceSearchIndex());
  return index;
}
export function SearchPanel({ e }: { e: Editor }) {
  const dlg = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const index = workspaceIndex(e);
  const [query, change] = useState("");
  const [within, restrict] = useState("");
  const [response, setResponse] = useState(empty);
  const [searching, setSearching] = useState(true);
  const [active, setActive] = useState(0);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0),
    pending = useRef(false);
  const restore = useRef<HTMLElement | null>(null);
  const moved = useRef(false);
  const result = response.results;
  const selected = result[active];

  useLayoutEffect(() => {
    restore.current = document.activeElement as HTMLElement | null;
    const dialog = dlg.current!;
    dialog.showModal();
    input.current?.focus();
    return () => {
      dialog.close();
      if (!moved.current && restore.current?.isConnected)
        restore.current.focus();
    };
  }, []);

  useEffect(() => {
    const id = ++request.current;
    const controller = new AbortController();
    const repo = e.repo;
    const current = e.board;
    // Debounce scans; keep only a bounded text projection while this modal is open.
    const timer = window.setTimeout(
      async () => {
        const next = await findWorkspace(repo, current, query, {
          within,
          signal: controller.signal,
          index,
        });
        if (
          controller.signal.aborted ||
          id !== request.current ||
          e.repo !== repo
        )
          return;
        setActive(0);
        setResponse(next);
        setSearching(false);
      },
      query.trim() ? 160 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [e, index, query, within]);

  function edit(value: string, project = within) {
    if (value === query && project === within) return;
    request.current++; // Invalidate a pending scan before React runs effect cleanup.
    setResponse(empty);
    setSearching(true);
    setActive(0);
    setError("");
    change(value);
    restrict(project);
  }
  function move(step: number) {
    if (!result.length) return;
    const next = (active + step + result.length) % result.length;
    setActive(next);
    dlg.current
      ?.querySelector("#workspace-search-" + next)
      ?.scrollIntoView({ block: "nearest" });
  }
  async function choose(hit?: SearchResult) {
    if (!hit || pending.current || searching) return;
    if (hit.kind === "project") {
      edit("", hit.title);
      input.current?.focus();
      return;
    }
    pending.current = true;
    setOpening(true);
    setError("");
    try {
      moved.current = true;
      if (!(await openSearchResult(e, hit)))
        throw Error("Could not open this match.");
    } catch (err) {
      moved.current = false;
      setError(
        err instanceof Error ? err.message : "Could not open this match.",
      );
    } finally {
      pending.current = false;
      setOpening(false);
    }
  }
  function close() {
    if (!pending.current) e.menu("");
  }

  return (
    <dialog
      ref={dlg}
      className={s.dialog}
      data-popup=""
      aria-labelledby="workspace-search-title"
      onCancel={(ev) => {
        ev.preventDefault();
        close();
      }}
      onKeyDown={(ev) => {
        // Prevent the editor's global key handler from interpreting search
        // keystrokes as canvas tools, nudges, or delete commands.
        ev.stopPropagation();
        if (ev.key === "Escape") {
          ev.preventDefault();
          close();
          return;
        }
        if (ev.target !== input.current) return;
        if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
          ev.preventDefault();
          move(ev.key === "ArrowDown" ? 1 : -1);
        } else if (ev.key === "Enter" && !ev.nativeEvent.isComposing) {
          ev.preventDefault();
          void choose(selected);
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
        <h2 id="workspace-search-title">Find anything</h2>
        <button
          type="button"
          aria-label="Close search"
          disabled={opening}
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className={s.input}>
        <Search aria-hidden="true" />
        <input
          ref={input}
          role="combobox"
          aria-label="Search workspace"
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder="Projects, papers, notes…"
          aria-controls="workspace-search-results"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-activedescendant={
            selected ? "workspace-search-" + active : undefined
          }
          disabled={opening}
          onChange={(ev) => edit(ev.target.value)}
        />
      </div>
      {within && (
        <div className={s.scope}>
          <Folder aria-hidden="true" />
          {within}
          <button
            type="button"
            aria-label="Search all projects"
            disabled={opening}
            onClick={() => {
              edit(query, "");
              input.current?.focus();
            }}
          >
            <X />
          </button>
        </div>
      )}
      <p className={s.summary} role="status">
        {opening
          ? "Opening paper…"
          : searching
            ? "Searching this workspace…"
            : response.partial
              ? "Only the current paper could be searched."
              : "On this device · cloud paper names only"}
      </p>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      <div
        className={s.results}
        role="listbox"
        aria-label="Search results"
        id="workspace-search-results"
        aria-busy={searching || opening}
      >
        {!searching && !result.length && (
          <p className={s.noResults}>
            {query.trim()
              ? "No matching projects, papers, or notes."
              : "No papers in this project."}
          </p>
        )}
        {result.map((hit, i) => {
          const Icon = icons[hit.kind];
          return (
            <button
              type="button"
              key={hit.key}
              id={"workspace-search-" + i}
              role="option"
              aria-selected={i === active}
              className={s.result}
              tabIndex={-1}
              disabled={opening}
              onClick={() => void choose(hit)}
              onMouseEnter={() => setActive(i)}
            >
              <Icon aria-hidden="true" />
              <span className={s.details}>
                <span className={s.title}>{hit.title}</span>
                <small>
                  {label[hit.kind]}
                  {hit.context && hit.context !== label[hit.kind] ? " · " + hit.context : ""}
                  {hit.remote ? " · Cloud only" : ""}
                </small>
              </span>
              <ChevronRight className={s.arrow} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <footer className={s.footer}>
        <span>
          {!searching && response.total > result.length
            ? `Showing ${result.length} of ${response.total}`
            : "↑ ↓ Navigate"}
        </span>
        <span>Enter to open · Esc to close</span>
      </footer>
    </dialog>
  );
}
