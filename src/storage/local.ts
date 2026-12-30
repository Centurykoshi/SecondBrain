import { openDB } from "idb";
import type { Board, Asset, Session, Shape } from "../editor/model";
export interface BoardRepository {
  getBoard(id: string): Promise<Board | undefined>;
  saveBoard(b: Board): Promise<void>;
  deleteBoard(id: string): Promise<void>;
  listBoards(): Promise<{ id: string; name: string }[]>;
}
export interface AssetStore {
  prefetch?(ids: string[]): void;
  save(a: Asset): Promise<void>;
  get(id: string): Promise<Asset | undefined>;
  remove(id: string): Promise<void>;
}
export async function openLocal(
  warn: (s: string) => void,
  name = "paperboard",
) {
  return openDB(name, 2, {
    upgrade(db, old) {
      if (old < 1)
        for (const name of ["boards", "assets", "prefs"])
          db.createObjectStore(name);
      if (old < 2) db.createObjectStore("shapes");
    },
    blocked() {
      warn("Storage upgrade blocked. Close other Paperboard tabs.");
    },
    blocking() {
      warn("A newer version is available. Reload this tab.");
    },
    terminated() {
      warn("Storage disconnected. Export a backup now.");
    },
  });
}
type Meta = {
  cloud?: number;
  pending?: boolean;
  updated?: number;
  board: Board;
  revision: number;
  lists: string[][];
};
export class Local implements BoardRepository, AssetStore {
  db: ReturnType<typeof openLocal>;
  volatile = false;
  temporary = new Map<string, Asset>();
  revisions = new Map<string, number>();
  last = new Map<string, Map<string, Shape>>();
  constructor(
    warn: (s: string) => void,
    readonly owner?: string,
  ) {
    this.db = openLocal(
      warn,
      owner ? "paperboard-account-" + owner : "paperboard",
    );
  }
  protected async snapshot(id: string) {
    const tx = (await this.db).transaction(["boards", "shapes"]);
    const meta: Meta = await tx.objectStore("boards").get(id);
    if (!meta) return;
    const { board, lists, revision } = meta;
    const store = tx.objectStore("shapes");
    if (lists) {
      const records: Shape[] = await store.getAll(
        IDBKeyRange.bound([id], [id, []]),
      );
      const table = new Map(records.map((s) => [s.id, s]));
      board.pages.forEach((p, i) => {
        p.shapes = lists[i].map((k) => {
          const s = table.get(k);
          if (!s) throw Error("Incomplete document");
          return s;
        });
      });
    }
    this.revisions.set(id, revision);
    this.last.set(
      id,
      new Map(
        board.pages.flatMap((p) => p.shapes.map((s) => [s.id, s] as const)),
      ),
    );
    return { board, revision, cloud: meta.cloud, pending: meta.pending };
  }
  async getBoard(id: string) {
    return (await this.snapshot(id))?.board;
  }
  async saveBoard(
    b: Board,
    session?: Session,
    received?: number,
    receipt?: {
      expected:
        { revision: number; cloud?: number; pending?: boolean } | undefined;
      current: () => boolean;
    },
  ) {
    const tx = (await this.db).transaction(
      ["boards", "shapes", "prefs"],
      "readwrite",
    );
    const meta = tx.objectStore("boards"),
      store = tx.objectStore("shapes");
    const old: Meta = await meta.get(b.id);
    // A remote read began before its network/media awaits. Compare its
    // captured metadata inside the same read-write transaction that installs
    // the document; a later local edit/acknowledgement must never be replaced.
    if (
      receipt &&
      (!receipt.current() ||
        old?.revision !== receipt.expected?.revision ||
        old?.cloud !== receipt.expected?.cloud ||
        old?.pending !== receipt.expected?.pending)
    )
      throw Error(
        "Local changes arrived while opening the cloud board. Retry.",
      );
    if (old?.revision !== this.revisions.get(b.id))
      throw Error(
        "Another tab saved changes. Export a backup before reloading.",
      );
    const prev = this.last.get(b.id),
      next = new Map<string, Shape>(),
      writes: Promise<unknown>[] = [];
    const lists = b.pages.map((p) =>
      p.shapes.map((s) => {
        next.set(s.id, s);
        if (prev?.get(s.id) !== s) writes.push(store.put(s, [b.id, s.id]));
        return s.id;
      }),
    );
    prev?.forEach((_, k) => {
      if (!next.has(k)) writes.push(store.delete([b.id, k]));
    });
    const revision = (old?.revision || 0) + 1;
    writes.push(
      meta.put(
        {
          board: { ...b, pages: b.pages.map((p) => ({ ...p, shapes: [] })) },
          revision,
          ...(this.owner
            ? {
                cloud: received ?? old?.cloud ?? 0,
                pending: received === undefined,
              }
            : {}),
          updated: Date.now(),
          lists,
        },
        b.id,
      ),
    );
    if (session)
      writes.push(
        tx.objectStore("prefs").put(session, b.id),
        tx.objectStore("prefs").put(b.id, "last"),
      );
    await Promise.all([...writes, tx.done]);
    this.revisions.set(b.id, revision);
    this.last.set(b.id, next);
  }
  async journal(): Promise<Meta[]> {
    return (await this.db).getAll("boards");
  }
  async acknowledge(id: string, revision: number, cloud: number) {
    const tx = (await this.db).transaction("boards", "readwrite");
    const meta: Meta = await tx.store.get(id);
    if (meta && (meta.cloud ?? 0) <= cloud)
      await tx.store.put(
        { ...meta, cloud, pending: meta.revision !== revision },
        id,
      );
    await tx.done;
  }
  async session(id: string): Promise<Session | undefined> {
    return (await this.db).get("prefs", id);
  }
  async latest(): Promise<string | undefined> {
    return (await this.db).get("prefs", "last");
  }
  async saveSession(id: string, s: Session) {
    const db = await this.db;
    const tx = db.transaction("prefs", "readwrite");
    await Promise.all([tx.store.put(s, id), tx.store.put(id, "last"), tx.done]);
  }
  // Project names are stored on each paper. Rename metadata and preferences
  // together without rewriting stroke records or replacing cloud revisions.
  async renameProject(from: string, value: string, activeId: string) {
    const to = value.trim();
    if (this.volatile || !to || to.length > 80) throw Error("Enter a valid project name.");
    const db = await this.db;
    const tx = db.transaction(["boards", "prefs"], "readwrite");
    const prefs = tx.objectStore("prefs"), boards = tx.objectStore("boards");
    const rows: Meta[] = await boards.getAll();
    const names: string[] = await prefs.get("projects:v1") || [];
    const colors: Record<string,string> = await prefs.get("folderTints:v1") || {};
    const members = rows.filter(m => m.board.project === from);
    if (!members.length && !names.includes(from)) throw Error("Project changed. Reopen the sidebar.");
    const all = [...names, ...rows.map(m => m.board.project)];
    if (all.some(n => n && n !== from && n.toLowerCase() === to.toLowerCase()))
      throw Error("Choose a different project name.");
    const active = rows.find(m => m.board.id === activeId);
    if (active && active.revision !== this.revisions.get(activeId))
      throw Error("Another tab changed this paper. Reload before renaming.");
    const next = Array.from(new Set([...names, from].map(n => n === from ? to : n)));
    const tint = colors["#" + from];
    delete colors["#" + from];
    if (tint) colors["#" + to] = tint;
    await Promise.all([
      prefs.put(next, "projects:v1"), prefs.put(colors, "folderTints:v1"),
      ...members.map(m => boards.put({
        ...m, board: { ...m.board, project: to }, revision: m.revision + 1,
        ...(this.owner ? { pending: true } : {}),
      }, m.board.id)),
      tx.done,
    ]);
    if (active?.board.project === from) this.revisions.set(activeId, active.revision + 1);
    return { next, colors };
  }
  async listBoards() {
    return (await this.db).getAll("boards").then((a: Meta[]) =>
      a
        .map((m) => ({
          id: m.board.id,
          name: m.board.name,
          project: m.board.project,
          labelColor: m.board.labelColor,
          updated: m.updated || 0,
        }))
        .sort((a, b) => b.updated - a.updated),
    );
  }
  async deleteBoard(id: string) {
    const db = await this.db;
    const tx = db.transaction(["boards", "shapes", "prefs"], "readwrite");
    await Promise.all([
      tx.objectStore("boards").delete(id),
      tx.objectStore("prefs").delete(id),
      tx.objectStore("shapes").delete(IDBKeyRange.bound([id], [id, []])),
      tx.done,
    ]);
    this.last.delete(id);
    this.revisions.delete(id);
  }
  async save(a: Asset) {
    if (this.volatile) {
      this.temporary.set(a.id, a);
      return;
    }
    await (await this.db).put("assets", a, a.id);
  }
  // Batch visible reads in one transaction. Blobs remain encoded until the decode queue needs them.
  private prefetched = new Map<string, Promise<Asset | undefined>>();
  prefetch(ids: string[]) {
    if (this.volatile || this.prefetched.size > 8) return;
    const tx = this.db.then((db) => db.transaction("assets"));
    for (const id of ids)
      if (!this.prefetched.has(id)) {
        const asset = tx.then((t) => t.store.get(id)).catch(() => undefined);
        this.prefetched.set(id, asset);
      }
  }
  async get(id: string): Promise<Asset | undefined> {
    if (this.volatile) return this.temporary.get(id);
    const next = this.prefetched.get(id);
    if (next) {
      this.prefetched.delete(id);
      return next;
    }
    return (await this.db).get("assets", id);
  }
  async remove(id: string) {
    if (this.volatile) {
      this.temporary.delete(id);
      return;
    }
    await (await this.db).delete("assets", id);
  }
}
