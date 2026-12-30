import type { AssetStore } from "../storage/local";
import { encode } from "./media";
export class Cache {
  entries = new Map<string, ImageBitmap>();
  revision = 0;
  bytes = 0;
  evictions = 0;
  running = 0;
  alive = true;
  queue = new Map<string, () => Promise<void>>();
  loading = new Set<string>();
  missing = new Set<string>();
  desired = new Set<string>();
  constructor(
    private store: AssetStore,
    private render: () => void,
    private warn: (m: string) => void,
    public budget = 128 * 1024 * 1024,
  ) {}
  begin() {
    this.desired.clear();
    this.queue.clear();
  }
  use(key: string) {
    const img = this.entries.get(key);
    if (img) {
      this.entries.delete(key);
      this.entries.set(key, img);
    }
    return img;
  }
  put(key: string, img: ImageBitmap) {
    const prev = this.entries.get(key);
    if (prev) {
      this.bytes -= prev.width * prev.height * 4;
      prev.close();
      this.entries.delete(key);
    }
    this.revision++;
    this.entries.set(key, img);
    this.bytes += img.width * img.height * 4;
    while (this.bytes > this.budget && this.entries.size) {
      const [k, v] = this.entries.entries().next().value!;
      this.entries.delete(k);
      this.bytes -= v.width * v.height * 4;
      v.close();
      this.evictions++;
    }
  }
  image(id: string, px: number, dense = false) {
    const res = dense ? 64 : px <= 256 ? 256 : px <= 768 ? 768 : 1600;
    const key = id + ":" + res,
      thumb = id + ":" + (dense ? 64 : 256);
    const found = this.use(key);
    this.desired.add(key);
    if (found || this.missing.has(id)) return found;
    const small = this.use(thumb);
    const k = small ? key : thumb;
    this.desired.add(k);
    if (!this.loading.has(k))
      this.queue.set(k, async () => {
        const asset = await this.store.get(id);
        if (!asset) throw Error("missing");
        if (!this.desired.has(k) || !this.alive) return;
        let file = small ? asset.file : asset.thumb;
        if (small && res === 768 && Math.max(asset.w, asset.h) > 768) {
          if (!asset.preview) {
            const orig = await createImageBitmap(file);
            try {
              asset.preview = (await encode(orig, 768, 80000)).file;
              await this.store.save(asset).catch(() => {});
            } finally {
              orig.close();
            }
          }
          file = asset.preview;
        }
        const img = await createImageBitmap(
          file,
          dense
            ? asset.w > asset.h
              ? { resizeWidth: 64 }
              : { resizeHeight: 64 }
            : {},
        );
        if (!this.alive || !this.desired.has(k)) img.close();
        else this.put(k, img);
      });
    return (
      small ||
      this.use(id + ":64") ||
      this.use(id + ":768") ||
      this.use(id + ":1600")
    );
  }
  pump() {
    if (
      this.queue.size > 24 &&
      this.queue.size % 32 === 0 &&
      this.store.prefetch
    ) {
      const ids: string[] = [];
      for (const k of this.queue.keys()) {
        ids.push(k.split(":")[0]);
        if (ids.length >= 32) break;
      }
      this.store.prefetch(ids);
    }
    while (this.running < 4 && this.queue.size && this.alive) {
      const [k, load] = this.queue.entries().next().value!;
      this.queue.delete(k);
      this.running++;
      this.loading.add(k);
      load()
        .catch(() => {
          this.missing.add(k.split(":")[0]);
          this.warn(
            "Missing or unreadable image. Restore a backup to recover it.",
          );
        })
        .finally(() => {
          this.running--;
          this.loading.delete(k);
          if (this.alive) {
            this.pump();
            if (
              !this.running ||
              this.desired.size < 100 ||
              this.revision % 300 === 0
            )
              this.render();
          }
        });
    }
  }
  close() {
    this.alive = false;
    this.queue.clear();
    this.entries.forEach((i) => i.close());
    this.entries.clear();
    this.bytes = 0;
  }
}
