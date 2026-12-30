import type { Editor } from "../editor/Editor";
import type { Board, Shape } from "../editor/model";
import type { Local } from "../storage/local";

export type SearchKind = "project" | "paper" | "page" | "note" | "text";
export type SearchResult = {
  kind: SearchKind;
  title: string;
  context: string;
  project?: string;
  board?: string;
  page?: string;
  shape?: string;
  remote?: boolean;
  key: string;
};
type SearchDocument = Pick<Board, "id" | "name" | "project" | "pages">;
type Cached = {
  bin?:string;
  board: Board;
  lists?: string[][];
  revision?: number;
  updated?: number;
};
type Ranked = { score: number; result: SearchResult };
type SearchRow = { id: string; name: string; project?: string };
export type SearchResponse = {
  results: SearchResult[];
  total: number;
  partial: boolean;
};

const key = (s: string) => s.normalize("NFKC").toLowerCase();
const maxResults = 60;
export function tokens(query: string) {
  return [...new Set(key(query).trim().split(/\s+/).filter(Boolean))].slice(
    0,
    12,
  );
}

export function rankResult(
  title: string,
  context: string,
  terms: readonly string[],
  kind: SearchKind,
) {
  const t = key(title);
  const c = key(context);
  if (!terms.length) return 0;
  if (!terms.every((q) => t.includes(q) || c.includes(q))) return -1;
  // A page/note must match something in its own name/content, not just
  // inherit hundreds of identical matches from its project or paper.
  const direct = terms.filter((q) => t.includes(q)).length;
  if (!direct && kind !== "paper") return -1;
  const exact = t === terms.join(" ");
  const starts = t.startsWith(terms.join(" "));
  return (
    (exact ? 100 : starts ? 45 : 0) +
    direct * 10 +
    (kind === "project" ? 6 : kind === "paper" ? 4 : kind === "page" ? 2 : 0)
  );
}

export function snippet(value: string, terms: readonly string[], limit = 140) {
  // Collapse whitespace only for rendering. Original note remains unchanged.
  const text = value.replace(/\s+/g, " ").trim();
  const lower = key(text);
  const hits = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0);
  const start = hits.length ? Math.max(0, Math.min(...hits) - 36) : 0;
  const stop = start + limit;
  return (
    (start ? "…" : "") +
    text.slice(start, stop) +
    (stop < text.length ? "…" : "")
  );
}

class Collector {
  readonly terms: string[];
  readonly ranked: Ranked[] = [];
  total = 0;
  constructor(
    query: string,
    readonly within = "",
  ) {
    this.terms = tokens(query);
  }
  add(r: SearchResult, fullTitle = r.title) {
    if (this.within && r.project !== this.within) return;
    const score = rankResult(fullTitle, r.context, this.terms, r.kind);
    if (score < 0) return;
    this.total++;
    // Stable traversal order breaks score ties; retain only the best 60.
    const end = this.ranked.findIndex((hit) => hit.score < score);
    if (end < 0 && this.ranked.length >= maxResults) return;
    // Build snippets only for matches entering the finite result list.
    const result =
      r.kind === "text" || r.kind === "note"
        ? { ...r, title: snippet(fullTitle, this.terms) }
        : r;
    if (end >= 0) this.ranked.splice(end, 0, { score, result });
    else this.ranked.push({ score, result });
    if (this.ranked.length > maxResults) this.ranked.pop();
  }
  projects(names: Iterable<string>) {
    if (this.within) return;
    for (const name of names)
      this.add({
        kind: "project",
        title: name,
        context: "Project",
        project: name,
        key: "project:" + name,
      });
  }
  paper(row: SearchRow, remote = false) {
    this.add({
      kind: "paper",
      title: row.name,
      project: row.project,
      context: row.project || "Paper",
      board: row.id,
      remote,
      key: "paper:" + row.id,
    });
  }
  content(b: SearchDocument, add = (r: SearchResult) => this.add(r)) {
    for (const p of b.pages) {
      if (p.deleted || !this.terms.length) continue;
      add(pageEntry(b, p));
      for (const shape of p.shapes) {
        const entry = shapeEntry(b, p, shape);
        if (entry) add(entry);
      }
    }
  }
  result(partial = false): SearchResponse {
    return {
      results: this.ranked.map((r) => r.result),
      total: this.total,
      partial,
    };
  }
}

function path(b: SearchDocument) {
  return b.project ? b.project + " › " + b.name : b.name;
}
function pageEntry(
  board: SearchDocument,
  page: Board["pages"][number],
): SearchResult {
  return {
    kind: "page",
    title: page.name,
    context: path(board),
    board: board.id,
    project: board.project,
    page: page.id,
    key: "page:" + board.id + ":" + page.id,
  };
}
function shapeEntry(
  board: SearchDocument,
  page: Board["pages"][number],
  shape: Shape,
): SearchResult | undefined {
  if (
    page.deleted ||
    (shape.kind !== "text" && shape.kind !== "note") ||
    !shape.text?.trim()
  )
    return;
  return {
    kind: shape.kind,
    title: shape.text,
    context: path(board) + " › " + page.name,
    board: board.id,
    project: board.project,
    page: page.id,
    shape: shape.id,
    key: "shape:" + board.id + ":" + page.id + ":" + shape.id,
  };
}

type Projection = { stamp: string; entries: SearchResult[]; units: number };
const maxIndexedEntries = 25000;
const maxIndexedUnits = 4000000;
function stamp(meta: Cached) {
  // Older metadata without a revision is still searchable but not memoized.
  if (!Number.isSafeInteger(meta.revision)) return undefined;
  return JSON.stringify([
    meta.revision,
    meta.updated,
    meta.board.name,
    meta.board.project,
  ]);
}
const entryUnits = (r: SearchResult) =>
  r.title.length +
  r.context.length +
  r.key.length +
  (r.project?.length || 0) +
  (r.board?.length || 0) +
  (r.page?.length || 0) +
  (r.shape?.length || 0) +
  64;

/** Workspace-lifetime, owner-scoped text projection, never persisted. Full shape
 * arrays, drawings and assets do not enter the index. Every query rechecks
 * metadata revisions and always reads the current paper from editor memory. */
export class WorkspaceSearchIndex {
  private repo?: Local;
  private current = "";
  private papers = new Map<string, Projection>();
  private entries = 0;
  private units = 0;
  private generation = 0;
  private remove(id: string) {
    const old = this.papers.get(id);
    if (!old) return;
    this.entries -= old.entries.length;
    this.units -= old.units;
    this.papers.delete(id);
  }
  reconcile(repo: Local, current: string, all: Cached[]) {
    if (this.repo !== repo || this.current !== current) {
      this.papers.clear();
      this.entries = 0;
      this.units = 0;
      this.repo = repo;
      this.current = current;
    }
    const byId = new Map(all.map((m) => [m.board.id, stamp(m)]));
    for (const [id, item] of this.papers)
      if (id === current || byId.get(id) !== item.stamp) this.remove(id);
    return ++this.generation;
  }
  get(meta: Cached, generation = this.generation) {
    if (generation !== this.generation) return;
    const item = this.papers.get(meta.board.id);
    return item && item.stamp === stamp(meta) ? item.entries : undefined;
  }
  writer(meta: Cached, generation = this.generation) {
    const signature = stamp(meta);
    let list: SearchResult[] | undefined =
      signature === undefined ? undefined : [];
    let units = 0;
    return {
      add: (entry: SearchResult) => {
        if (!list || generation !== this.generation) {
          list = undefined;
          return;
        }
        units += entryUnits(entry);
        if (
          this.entries + list.length + 1 > maxIndexedEntries ||
          this.units + units > maxIndexedUnits
        ) {
          list = undefined;
          return;
        }
        list.push(entry);
      },
      save: () => {
        if (!list || signature === undefined || generation !== this.generation)
          return;
        this.remove(meta.board.id);
        if (
          this.entries + list.length > maxIndexedEntries ||
          this.units + units > maxIndexedUnits
        )
          return;
        this.papers.set(meta.board.id, {
          stamp: signature,
          entries: list,
          units,
        });
        this.entries += list.length;
        this.units += units;
      },
    };
  }
}

type Options = {
  within?: string;
  signal?: AbortSignal;
  index?: WorkspaceSearchIndex;
};
/** Scan only the current repository's cached document records. No getBoard()
 * calls during search, so no revision/cache mutation, asset loads or cloud
 * downloads. The active board is read from the editor, including unsaved text. */
export async function findWorkspace(
  repo: Local,
  current: Board,
  query: string,
  { within = "", signal, index }: Options = {},
): Promise<SearchResponse> {
  const fallback = () => {
    const local = new Collector(query, within);
    local.projects(current.project ? [current.project] : []);
    local.paper(current);
    local.content(current);
    return local.result(true);
  };
  if (repo.volatile || signal?.aborted) return fallback();
  try {
    const db = await repo.db;
    if (signal?.aborted) return fallback();
    // listBoards on Cloud reads its known metadata snapshot (no network).
    const rows: SearchRow[] = await repo.listBoards();
    const folders: string[] = (await db.get("prefs", "projects:v1")) || [];
    if (signal?.aborted) return fallback();
    const tx = db.transaction(["boards", "shapes"]);
    const all = (await tx.objectStore("boards").getAll() as Cached[]).filter(m=>!m.bin);
    if (signal?.aborted) {
      await tx.done;
      return fallback();
    }
    const generation = index?.reconcile(repo, current.id, all);
    // Use current memory over its stored revision.
    const cached = new Set(all.map((m) => m.board.id));
    const byId = new Map(rows.map((r) => [r.id, r]));
    byId.set(current.id, current);
    const names = new Set([
      ...folders,
      ...[...byId.values()].flatMap((r) => (r.project ? [r.project] : [])),
      ...all.flatMap((m) => (m.board.project ? [m.board.project] : [])),
    ]);
    const hits = new Collector(query, within);
    hits.projects(names);
    for (const r of byId.values())
      hits.paper(r, r.id !== current.id && !cached.has(r.id));
    hits.content(current);

    if (hits.terms.length) {
      const shapes = tx.objectStore("shapes");
      for (const meta of all) {
        const { board, lists } = meta;
        if (signal?.aborted) break;
        if (board.id === current.id || (within && board.project !== within))
          continue;
        const prior = index?.get(meta, generation);
        if (prior) {
          for (const entry of prior) hits.add(entry);
          continue;
        }
        const projection = index?.writer(meta, generation);
        const collect = (entry: SearchResult) => {
          hits.add(entry);
          projection?.add(entry);
        };
        if (!lists) {
          hits.content(board, collect); // older boards still storing embedded shapes
          if (!signal?.aborted) projection?.save();
          continue;
        }
        const pageFor = new Map<string, Board["pages"][number]>();
        for (let i = 0; i < board.pages.length; i++) {
          const p = board.pages[i];
          if (p.deleted) continue;
          collect(pageEntry(board, p));
          for (const id of lists[i] || []) pageFor.set(id, p);
        }
        if (!pageFor.size) {
          projection?.save();
          continue;
        }
        // Read bounded batches rather than a round-trip for every shape.
        // Asset blobs are in a separate store and no raw drawing arrays are
        // retained beyond a batch. Check cancellation between batches.
        let after: string | undefined;
        while (!signal?.aborted) {
          const batch: Shape[] = await shapes.getAll(
            IDBKeyRange.bound(
              after === undefined ? [board.id] : [board.id, after],
              [board.id, []],
              after !== undefined,
            ),
            64,
          );
          if (!batch.length) break;
          for (const s of batch) {
            const p =
              (s.kind === "text" || s.kind === "note") && pageFor.get(s.id);
            if (p) {
              const entry = shapeEntry(board, p, s);
              if (entry) collect(entry);
            }
          }
          if (batch.length < 64) break;
          const last = batch[batch.length - 1].id;
          if (typeof last !== "string" || last === after)
            throw Error("Could not continue searching this paper.");
          after = last;
        }
        if (!signal?.aborted) projection?.save();
      }
    }
    await tx.done;
    return hits.result(!!signal?.aborted);
  } catch {
    // IndexedDB denied or unavailable: the live in-memory board is still
    // useful, but never imply a full-workspace search succeeded.
    return fallback();
  }
}

export async function openSearchResult(e: Editor, hit: SearchResult) {
  if (!hit.board || !e.ready) return false;
  const repo = e.repo;
  if (e.busy) throw Error("Finish your image import before opening a match.");
  if (hit.board !== e.board.id) {
    await e.flush();
    if (e.repo !== repo)
      throw Error("The workspace changed. Try searching again.");
    if (e.failed || repo.volatile)
      throw Error(
        "Save a backup before switching papers. This board has unsaved changes.",
      );
    const other = await repo.getBoard(hit.board);
    if (!other || e.repo !== repo)
      throw Error("This paper is no longer available here.");
    // Validate the exact destination before changing the current document.
    if (
      hit.page &&
      !other.pages.some(
        (p) =>
          p.id === hit.page &&
          !p.deleted &&
          (!hit.shape || p.shapes.some((s) => s.id === hit.shape)),
      )
    )
      throw Error("This match changed. Try searching again.");
    await e.open(other);
  }
  if (hit.page) {
    const target = e.board.pages.find((p) => p.id === hit.page && !p.deleted);
    if (
      !target ||
      (hit.shape && !target.shapes.some((s) => s.id === hit.shape))
    )
      throw Error("This match changed. Try searching again.");
    if (target.id !== e.pid) e.pageAction("open", target.id);
  }
  e.tool("select");
  if (hit.shape) {
    e.select([hit.shape]);
    e.fit(true);
  }
  if (
    typeof matchMedia === "function" &&
    matchMedia("(max-width: 819px)").matches
  )
    e.toggleSidebar(false);
  e.menu("");
  // Preserve the normal reading/editing viewport save mechanism.
  e.schedule();
  requestAnimationFrame(() => e.top?.focus({ preventScroll: true }));
  return true;
}
