import type { BinTarget, BinEntry } from "./bin";
import { Local } from "./local";
import {
  type Asset,
  type Board,
  type Session,
  boardAssetIds,
  reidentifyBoard,
} from "../editor/model";
import { documentSchema, media as mediaSchema, type Media } from "./format";
import { detect } from "../features/media";

type Remote = { id: string; name: string; revision: number };
export type Account = { id: string; email: string };
const limit = 3145728;
const pendingKey = "secondbrain.copy";
const refreshKey = "secondbrain.refresh";
const mediaBatchSize = 8;

async function bounded<T, R>(
  items: readonly T[],
  concurrency: number,
  work: (item: T) => Promise<R>,
) {
  let next = 0;
  const results: R[] = [];
  let failed = false;
  let failure: unknown;
  const run = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        results[i] = await work(items[i]);
      } catch (err) {
        failed = true;
        failure = err;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, run),
  );
  if (failed) throw failure;
  return results;
}

type Prepared = { value: Media; chunks: Map<string, Blob>; fresh: boolean };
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
  private ensureOpen() {
    if (this.closed) throw Error("Cloud session closed");
  }
  private async call(
    query = "",
    method = "GET",
    body?: BodyInit,
    repair = false,
  ) {
    this.ensureOpen();
    const r = await fetch("/api/sync" + query, {
      method,
      body,
      headers: { "x-workspace": this.account.id },
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    // A confirmed document/part write may be acknowledged in its old
    // owner-scoped local journal even after closing; never accept stale reads.
    if (method === "GET") this.ensureOpen();
    if (r.status === 401)
      throw new SyncError("Session expired · Sign in again");
    if (r.status === 413)
      throw new SyncError("Sync limit reached · Saved locally");
    if (!r.ok && !(repair && (r.status === 409 || r.status === 422)))
      throw Error("Sync failed");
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
    const response: Remote[] | { rows: Remote[]; bin: BinEntry[] } = await (
      await this.call("?index=2")
    ).json();
    this.ensureOpen();
    const rows = Array.isArray(response) ? response : response.rows;
    this.remote = new Map(rows.map((r) => [r.id, r]));
    if (!Array.isArray(response))
      await this.changeBin({
        remote: response.bin,
        live: new Set(this.remote.keys()),
      });
  }
  private checkedFolder = new Map<string, number>();
  async folderMembers(name: string) {
    const known = new Map(
      (await this.journal()).map((row) => [row.board.id, row]),
    );
    const ids: string[] = [];
    const checked = new Map<string, number>();
    await bounded([...this.remote.values()], 2, async (remote) => {
      const row = known.get(remote.id);
      let project = row?.board.project;
      if (!row || row.cloud !== remote.revision) {
        const r = await this.call("?id=" + encodeURIComponent(remote.id));
        const doc = await new Response(
          r.body!.pipeThrough(new DecompressionStream("gzip")),
        ).json();
        if (Number(r.headers.get("x-revision")) !== remote.revision)
          throw Error("Folder changed. Try again.");
        project = doc.board.project;
      }
      if (project === name) {
        ids.push(remote.id);
        checked.set(remote.id, remote.revision);
      }
    });
    this.checkedFolder = checked;
    return ids;
  }
  override async trash(target: BinTarget) {
    if (!(await this.sync())) throw Error("Connect and sync before deleting.");
    const journal = await this.journal();
    const members = target.ids.map((id) => {
      const cached = journal.find((m) => m.board.id === id),
        remote = this.remote.get(id);
      if (
        !remote ||
        cached?.pending ||
        (target.kind === "folder"
          ? this.checkedFolder.get(id) !== remote.revision
          : cached && cached.cloud !== remote.revision)
      )
        throw Error("The paper changed. Reload before deleting.");
      return { id, revision: remote.revision };
    });
    await this.call("?bin=1", "POST", JSON.stringify({ ...target, members }));
    await this.index();
    return this.binItems();
  }
  override async restoreBin(key: string) {
    await this.call("?bin=1", "POST", JSON.stringify({ restore: key }));
    await this.index();
    return this.binItems();
  }
  private async prepareMedia(id: string, repair: boolean): Promise<Prepared> {
    this.ensureOpen();
    const db = await this.db;
    const known = mediaSchema.safeParse(await db.get("prefs", "media:" + id));
    if (!repair && known.success && known.data.id === id)
      return { value: known.data, chunks: new Map(), fresh: false };
    const asset = await this.get(id);
    if (!asset) throw new SyncError("Missing photo · Sync paused");
    const chunks = new Map<string, Blob>();
    const split = async (b: Blob) => {
      const keys: string[] = [];
      for (let i = 0; i < b.size; i += limit) {
        this.ensureOpen();
        const piece = b.slice(i, i + limit),
          key = await hash(piece);
        keys.push(key);
        chunks.set(key, piece);
      }
      return keys;
    };
    const value = mediaSchema.parse({
      id,
      w: asset.w,
      h: asset.h,
      file: await split(asset.file),
      thumb: await split(asset.thumb),
      original: asset.original ? await split(asset.original) : undefined,
    });
    return { value, chunks, fresh: true };
  }
  private async mediaBatch(ids: string[], repair: boolean): Promise<Media[]> {
    const prepared = await bounded(ids, 2, (id) =>
      this.prepareMedia(id, repair),
    );
    const chunks = new Map<string, Blob>();
    for (const item of prepared)
      for (const [key, blob] of item.chunks) chunks.set(key, blob);
    if (chunks.size) {
      const missing: string[] = await (
        await this.call("?missing", "POST", JSON.stringify([...chunks.keys()]))
      ).json();
      this.ensureOpen();
      if (!Array.isArray(missing) || missing.some((key) => !chunks.has(key)))
        throw Error("Invalid media response");
      // Keep PUTs serial: the server locks/quota-checks per owner. Do not
      // mark any new manifest confirmed until the complete batch succeeds.
      for (const key of new Set(missing))
        await this.call("?part=" + key, "PUT", chunks.get(key));
      this.ensureOpen();
      const tx = (await this.db).transaction("prefs", "readwrite");
      await Promise.all([
        ...prepared
          .filter((item) => item.fresh)
          .map(({ value }) => tx.store.put(value, "media:" + value.id)),
        tx.done,
      ]);
    }
    return prepared.map((item) => item.value);
  }
  private async download(m: Media) {
    this.ensureOpen();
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
    this.ensureOpen();
    await this.save(asset);
    this.ensureOpen();
    await (await this.db).put("prefs", m, "media:" + m.id);
  }
  private async push(
    board: Board,
    revision: number,
    repair = false,
  ): Promise<number> {
    this.ensureOpen();
    const ids = [...boardAssetIds(board)];
    const assets: Media[] = [];
    for (let i = 0; i < ids.length; i += mediaBatchSize)
      assets.push(
        ...(await this.mediaBatch(ids.slice(i, i + mediaBatchSize), repair)),
      );
    const json = new Blob([JSON.stringify({ board, assets })]);
    const bytes = await new Response(
      json.stream().pipeThrough(new CompressionStream("gzip")),
    ).blob();
    if (json.size > 64000000 || bytes.size > 4000000)
      throw new SyncError("Board too large · Saved locally");
    const r = await this.call("?rev=" + revision, "POST", bytes, true);
    // Server checked ownership/presence of every digest. Recover a stale
    // local confirmed manifest only on the server's explicit missing-part
    // rejection, not on each ordinary board edit. Never acknowledge 422.
    if (r.status === 422) {
      if (repair) throw new SyncError("Missing photo · Sync paused");
      return this.push(board, revision, true);
    }
    if (r.status === 409) return 0;
    const result = await r.json();
    if (!Number.isSafeInteger(result.revision) || result.revision <= revision)
      throw Error("Invalid cloud revision");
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
        this.ensureOpen();
        const rev = await this.push(board, row.cloud ?? 0);
        // The separate reader also owns the acknowledgement handle: an
        // editor unmount can close the Cloud handle while a confirmed POST
        // response is arriving. Preserve the exact same owner's revision.
        if (rev) await reader.acknowledge(id, row.revision, rev);
        else {
          this.ensureOpen();
          // Another device won the revision race. Keep this edit as a new board
          // and fetch the winning revision when the original is next opened.
          const copy = {
            ...reidentifyBoard(board),
            name: board.name.slice(0, 120) + " (conflict copy)",
          };
          const saved = await this.push(copy, 0);
          if (!saved) throw Error("Retry");
          await reader.acknowledge(id, row.revision, row.cloud ?? 0);
          this.notice = "Saved both versions · Reload";
        }
      }
    } finally {
      (await reader.db).close();
    }
  }
  private refreshIntent(id: string, newer: boolean) {
    try {
      const key = JSON.stringify([this.account.id, id]);
      if (newer) sessionStorage.setItem(refreshKey, key);
      else if (sessionStorage.getItem(refreshKey) === key)
        sessionStorage.removeItem(refreshKey);
    } catch {
      /* unavailable session storage: next start uses network-first */
    }
  }
  private async cycle() {
    if (this.closed) return;
    this.show("Syncing…");
    try {
      do {
        this.repeat = false;
        await this.send();
        if (this.closed) return;
        await this.index();
        this.ensureOpen();
        const current = (await this.journal()).find(
          (r) => r.board.id === this.active,
        );
        const newer =
          current &&
          (current.cloud ?? 0) < (this.remote.get(this.active)?.revision ?? 0);
        this.ensureOpen();
        if (current?.pending) this.repeat = true;
        if (this.active)
          this.refreshIntent(this.active, !!this.notice || !!newer);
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
    if (session) this.active = b.id;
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
        .map((r) => ({
          ...r,
          project: undefined,
          labelColor: undefined,
          updated: 0,
        })),
    ];
  }
  override async getBoard(id: string) {
    this.ensureOpen();
    const observed = await this.snapshot(id);
    this.ensureOpen();
    const remote = this.remote.get(id);
    if (
      observed?.pending ||
      !remote ||
      remote.revision <= (observed?.cloud ?? 0)
    )
      return observed?.board;
    const r = await this.call("?id=" + encodeURIComponent(id));
    const raw = await new Response(
      r.body!.pipeThrough(new DecompressionStream("gzip")),
    ).json();
    const { board, assets } = documentSchema.parse(raw);
    const revision = Number(r.headers.get("x-revision"));
    this.ensureOpen();
    if (
      board.id !== id ||
      !Number.isSafeInteger(revision) ||
      revision < remote.revision ||
      revision <= (observed?.cloud ?? 0)
    )
      throw Error("Invalid cloud board revision");
    await bounded(assets, 3, (a) => this.download(a));
    this.ensureOpen();
    await super.saveBoard(board, undefined, revision, {
      expected: observed,
      current: () => !this.closed,
    });
    return board;
  }
  async start() {
    const latest = await this.latest();
    const cached = latest ? await super.getBoard(latest) : undefined;
    try {
      this.ensureOpen();
      let copy: { account: string; board: string } | undefined;
      let refresh = true;
      try {
        const intent = sessionStorage.getItem(pendingKey);
        copy = intent ? JSON.parse(intent) : undefined;
        refresh =
          sessionStorage.getItem(refreshKey) ===
          JSON.stringify([this.account.id, latest]);
      } catch {
        /* unreliable intent storage: preserve network-first */
      }
      if (cached && copy?.account !== this.account.id && !refresh) {
        this.active = cached.id;
        // Editor.start calls sync after opening/flushing the local session.
        // That sync indexes only; it does not replace the active document.
        return cached;
      }
      await this.index();
      if (copy?.account === this.account.id && !this.closed) {
        const guest = new Local(() => {});
        try {
          const b = await guest.getBoard(copy.board);
          if (!b) throw Error("Board not found");
          for (const id of boardAssetIds(b)) {
            this.ensureOpen();
            const a = await guest.get(id);
            if (!a) throw Error("Missing image");
            this.ensureOpen();
            await this.save(a);
          }
          const copied = reidentifyBoard(b);
          const session = await guest.session(copy.board);
          this.ensureOpen();
          await this.saveBoard(copied, session);
          this.ensureOpen();
          sessionStorage.removeItem(pendingKey);
          return copied;
        } finally {
          (await guest.db).close();
        }
      }
      const key =
        latest && (cached || this.remote.has(latest))
          ? latest
          : this.remote.keys().next().value;
      if (key) {
        this.active = key;
        const board = await this.getBoard(key);
        this.ensureOpen();
        // A pending local edit must still sync before taking the remote.
        const current = (await this.journal()).find(
          (row) => row.board.id === key,
        );
        this.ensureOpen();
        this.refreshIntent(
          key,
          !!current &&
            (current.cloud ?? 0) < (this.remote.get(key)?.revision ?? 0),
        );
        return board;
      }
    } catch (err) {
      if (this.closed) throw err;
      this.report(err);
      if (latest) {
        const current = await super.getBoard(latest);
        this.ensureOpen();
        if (current) {
          this.active = current.id;
          return current;
        }
      }
      throw err;
    }
  }
}
