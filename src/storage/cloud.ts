import { Local } from "./local";
import { type Asset, type Board, type Session, uid } from "../editor/model";
import { documentSchema, type Media } from "./format";
import { detect } from "../features/media";

type Remote = { id: string; name: string; revision: number };
export type Account = { id: string; email: string };
const limit = 3145728;
const pendingKey = "secondbrain.copy";
export function copyAfterLogin(account: string, board: string) {
  sessionStorage.setItem(pendingKey, JSON.stringify({ account, board }));
}

async function hash(blob: Blob) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

class SyncError extends Error {}
export class Cloud extends Local {
  private remote = new Map<string, Remote>();
  private timer = 0;
  private running?: Promise<void>;
  private closed = false;
  private repeat = false;
  private notice = "";
  private active = "";
  private status = "";
  constructor(
    readonly account: Account,
    warn: (s: string) => void,
    private update: (s: string) => void,
  ) {
    super(warn, account.id);
  }
  private async call(query = "", method = "GET", body?: BodyInit) {
    const r = await fetch("/api/sync" + query, {
      method,
      body,
      headers: { "x-workspace": this.account.id },
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    if (r.status === 401)
      throw new SyncError("Session expired · Sign in again");
    if (r.status === 507)
      throw new SyncError("8 GB cloud limit reached · Saved locally");
    if (r.status === 429)
      throw new SyncError(method === "GET" ? "Cloud read limit reached" : "Cloud write limit reached · Saved locally");
    if (r.status === 413)
      throw new SyncError("Sync limit reached · Saved locally");
    if (!r.ok && r.status !== 409) throw Error("Sync failed");
    return r;
  }
  private show(s: string) {
    this.status = s;
    if (!this.closed) this.update(s);
  }
  private report(err: unknown) {
    this.show(err instanceof SyncError ? err.message : "Sync paused · Retry");
  }
  private async index() {
    const rows: Remote[] = await (await this.call()).json();
    this.remote = new Map(rows.map((r) => [r.id, r]));
  }
  private async media(id: string): Promise<Media> {
    const db = await this.db;
    const known = await db.get("prefs", "media:" + id);
    if (known) return known;
    const asset = await this.get(id);
    if (!asset) throw new SyncError("Missing photo · Sync paused");
    const chunks = new Map<string, Blob>();
    async function split(b: Blob) {
      const keys: string[] = [];
      for (let i = 0; i < b.size; i += limit) {
        const piece = b.slice(i, i + limit),
          key = await hash(piece);
        keys.push(key);
        chunks.set(key, piece);
      }
      return keys;
    }
    const value: Media = {
      id,
      w: asset.w,
      h: asset.h,
      file: await split(asset.file),
      thumb: await split(asset.thumb),
      original: asset.original ? await split(asset.original) : undefined,
    };
    const missing: string[] = await (
      await this.call("?missing", "POST", JSON.stringify([...chunks.keys()]))
    ).json();
    for (const key of missing)
      await this.call("?part=" + key, "PUT", chunks.get(key));
    await db.put("prefs", value, "media:" + id);
    return value;
  }
  private async download(m: Media) {
    if (await this.get(m.id)) return;
    const read = async (keys: string[]) => {
      const pieces: Blob[] = [];
      for (const k of keys) {
        const blob = await (await this.call("?part=" + k)).blob();
        if ((await hash(blob)) !== k) throw Error("Incomplete media");
        pieces.push(blob);
      }
      const b = new Blob(pieces);
      return b.slice(0, b.size, await detect(b));
    };
    const asset: Asset = {
      version: 1,
      id: m.id,
      w: m.w,
      h: m.h,
      file: await read(m.file),
      thumb: await read(m.thumb),
      original: m.original ? await read(m.original) : undefined,
    };
    await this.save(asset);
    await (await this.db).put("prefs", m, "media:" + m.id);
  }
  private async push(board: Board, revision: number) {
    const ids = new Set(
      board.pages.flatMap((p) =>
        p.shapes.flatMap((s) => (s.asset ? [s.asset] : [])),
      ),
    );
    const assets: Media[] = [];
    for (const id of ids) assets.push(await this.media(id));
    const json = new Blob([JSON.stringify({ board, assets })]);
    const bytes = await new Response(
      json.stream().pipeThrough(new CompressionStream("gzip")),
    ).blob();
    if (json.size > 64000000 || bytes.size > 4000000)
      throw new SyncError("Board too large · Saved locally");
    const r = await this.call("?rev=" + revision, "POST", bytes);
    if (r.status === 409) return 0;
    const result = await r.json();
    this.remote.set(board.id, {
      id: board.id,
      name: board.name,
      revision: result.revision,
    });
    return result.revision as number;
  }
  // Read upload snapshots in a separate repository so a background read never
  // advances the editor's optimistic local write guard.
  private async send() {
    const reader = new Local(() => {}, this.account.id);
    try {
      for (const row of await this.journal()) {
        if (!row.pending || this.closed) continue;
        const id = row.board.id,
          board = await reader.getBoard(id);
        if (!board || reader.revisions.get(id) !== row.revision) {
          this.repeat = true;
          continue;
        }
        const rev = await this.push(board, row.cloud ?? 0);
        if (rev) await this.acknowledge(id, row.revision, rev);
        else {
          // Another device won the revision race. Keep this edit as a new board
          // and fetch the winning revision when the original is next opened.
          const copy = {
            ...board,
            id: uid(),
            name: board.name.slice(0, 120) + " (conflict copy)",
          };
          const saved = await this.push(copy, 0);
          if (!saved) throw Error("Retry");
          await this.acknowledge(id, row.revision, row.cloud ?? 0);
          this.notice = "Saved both versions · Reload";
        }
      }
    } finally {
      (await reader.db).close();
    }
  }
  private async cycle() {
    this.show("Syncing…");
    try {
      do {
        this.repeat = false;
        await this.send();
        await this.index();
        const current = (await this.journal()).find(
          (r) => r.board.id === this.active,
        );
        const newer =
          current &&
          (current.cloud ?? 0) < (this.remote.get(this.active)?.revision ?? 0);
        if (current?.pending) this.repeat = true;
        this.show(this.notice || (newer ? "New version · Reload" : "Synced"));
      } while (this.repeat && !this.closed);
    } catch (err) {
      this.report(err);
    }
  }
  sync = async () => {
    clearTimeout(this.timer);
    if (this.closed) return false;
    if (!this.running) {
      const run = () => this.cycle();
      this.running = (
        navigator.locks
          ? navigator.locks.request("sb-sync-" + this.account.id, run)
          : run()
      )
        .then(() => {})
        .finally(() => {
          this.running = undefined;
        });
    }
    await this.running;
    return this.status === "Synced" || this.status.includes("Reload");
  };
  stop() {
    this.closed = true;
    clearTimeout(this.timer);
  }
  override async saveBoard(b: Board, session?: Session) {
    await super.saveBoard(b, session);
    if (this.closed) return;
    this.active = b.id;
    this.show("Syncing…");
    this.repeat = true;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.sync(), 800);
  }
  override async saveSession(id: string, s: Session) {
    this.active = id;
    await super.saveSession(id, s);
  }
  override async listBoards() {
    const local = await super.listBoards(),
      ids = new Set(local.map((b) => b.id));
    return [
      ...local,
      ...[...this.remote.values()]
        .filter((r) => !ids.has(r.id))
        .map((r) => ({ ...r, updated: 0 })),
    ];
  }
  override async getBoard(id: string) {
    const local = await super.getBoard(id);
    const info = (await this.journal()).find((r) => r.board.id === id);
    const remote = this.remote.get(id);
    if (info?.pending || !remote || remote.revision <= (info?.cloud ?? 0))
      return local;
    const r = await this.call("?id=" + encodeURIComponent(id));
    const raw = await new Response(
      r.body!.pipeThrough(new DecompressionStream("gzip")),
    ).json();
    const { board, assets } = documentSchema.parse(raw);
    if (board.id !== id) throw Error("Wrong board");
    for (const a of assets) await this.download(a);
    await super.saveBoard(
      board,
      undefined,
      Number(r.headers.get("x-revision")),
    );
    return board;
  }
  async start() {
    const latest = await this.latest();
    try {
      await this.index();
      const intent = sessionStorage.getItem(pendingKey);
      const copy = intent && JSON.parse(intent);
      if (copy?.account === this.account.id && !this.closed) {
        const guest = new Local(() => {});
        try {
          const b = await guest.getBoard(copy.board);
          if (!b) throw Error("Board not found");
          for (const id of new Set(
            b.pages.flatMap((p) =>
              p.shapes.flatMap((s) => (s.asset ? [s.asset] : [])),
            ),
          )) {
            const a = await guest.get(id);
            if (!a) throw Error("Missing image");
            await this.save(a);
          }
          b.id = uid();
          if (this.closed) return;
          await this.saveBoard(b, await guest.session(copy.board));
          sessionStorage.removeItem(pendingKey);
          return b;
        } finally {
          (await guest.db).close();
        }
      }
      const key = latest ?? this.remote.keys().next().value;
      if (key) {
        this.active = key;
        return await this.getBoard(key);
      }
    } catch (err) {
      this.report(err);
      if (latest) return super.getBoard(latest);
      throw err;
    }
  }
}
