import type { AssetStore } from "../storage/local";
const thumbnail = (key: string) => key.endsWith(":64") || key.endsWith(":256");
const memory = (img: ImageBitmap) => img.width * img.height * 4;

export function resolutionFor(px: number, dense = false) {
  return dense
    ? 64
    : px <= 256
      ? 256
      : px <= 768
        ? 768
        : px <= 1600
          ? 1600
          : 3200;
}
// Only interactive decoded previews are resized. Original encoded assets and
// export bytes are never modified, and small images are not upscaled.
export function decodeOptions(
  w: number,
  h: number,
  res: number,
): ImageBitmapOptions {
  if (res === 256 || Math.max(w, h) <= res) return {};
  return w > h
    ? { resizeWidth: res, resizeQuality: "medium" }
    : { resizeHeight: res, resizeQuality: "medium" };
}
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
  private blocked = new Set<string>();
  private priorVisible?: Set<string>;
  private visible = new Set<string>();
  private thumbnailJobs = new Set<string>();
  private upgrading = 0;
  private priority = new Map<string, number>();
  private idleAfter = 0;
  private upgradeTimer?: ReturnType<typeof setTimeout>;
  interact() {
    this.idleAfter = performance.now() + 120;
  }
  constructor(
    private store: AssetStore,
    private render: () => void,
    private warn: (m: string) => void,
    public budget = bitmapBudget(),
  ) {}
  begin() {
    this.priorVisible = this.blocked.size ? new Set(this.visible) : undefined;
    this.visible.clear();
    this.desired.clear();
    this.queue.clear();
    this.thumbnailJobs.clear();
    this.priority.clear();
  }
  finish() {
    const prior = this.priorVisible;
    this.priorVisible = undefined;
    if (
      prior &&
      (prior.size !== this.visible.size ||
        [...prior].some((k) => !this.visible.has(k)))
    ) {
      const retry = [...this.blocked].some((k) => this.desired.has(k));
      this.blocked.clear();
      if (retry) this.render();
    }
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
    const prev = this.entries.get(key),
      need = this.bytes - (prev ? memory(prev) : 0) + memory(img);
    let total = need;
    const victims = new Set<string>();
    // Favor keeping readable visible thumbnails. Reject an optional upgrade
    // if the working set doesn't fit, instead of evicting/redecoding it forever.
    const collect = (allow: (key: string) => boolean) => {
      for (const [k, v] of this.entries) {
        if (total <= this.budget) break;
        if (k === key || victims.has(k) || !allow(k)) continue;
        victims.add(k);
        total -= memory(v);
      }
    };
    collect((k) => !this.desired.has(k));
    if (thumbnail(key)) collect((k) => !thumbnail(k));
    if (total > this.budget) {
      img.close();
      this.blocked.add(key);
      return false;
    }
    for (const k of victims) {
      const v = this.entries.get(k)!;
      this.entries.delete(k);
      this.bytes -= memory(v);
      v.close();
      if (this.desired.has(k)) this.blocked.add(k);
      this.evictions++;
    }
    if (prev) {
      this.bytes -= memory(prev);
      prev.close();
      this.entries.delete(key);
    }
    this.revision++;
    this.entries.set(key, img);
    this.bytes += memory(img);
    this.blocked.delete(key);
    return true;
  }
  image(id: string, px: number, dense = false, priority = 0) {
    const res = resolutionFor(px, dense),
      key = id + ":" + res,
      thumb = id + ":" + (dense ? 64 : 256),
      found = this.use(key);
    this.visible.add(key);
    this.visible.add(thumb);
    this.desired.add(key);
    this.desired.add(thumb);
    if (found) return found;
    const small = this.use(thumb);
    const fallback = () => {
      // On zoom/crop changes keep the best already decoded useful tier, rather
      // than dropping immediately to the 256px thumbnail while an upgrade
      // is pending. Mark the borrowed tier visible until the target settles.
      const tiers =
        res === 3200
          ? [1600, 768, 256, 64]
          : res === 1600
            ? [3200, 768, 256, 64]
            : res === 768
              ? [1600, 3200, 256, 64]
              : res === 256
                ? [768, 1600, 3200, 64]
                : [256, 768, 1600, 3200];
      for (const tier of tiers) {
        if (tier === res) continue;
        const k = id + ":" + tier,
          image = this.use(k);
        if (image) {
          this.desired.add(k);
          return image;
        }
      }
      return undefined;
    };
    if (this.missing.has(id)) return fallback();
    const k = small ? key : thumb;
    if (!this.loading.has(k) && !this.blocked.has(k)) {
      if (thumbnail(k)) this.thumbnailJobs.add(k);
      else
        this.priority.set(
          k,
          Math.min(this.priority.get(k) ?? Infinity, priority),
        );
      this.queue.set(k, async () => {
        const asset = await this.store.get(id);
        if (!asset) throw Error("missing");
        if (!this.desired.has(k) || !this.alive) return;
        const tier = small ? res : dense ? 64 : 256,
          file = small ? asset.file : asset.thumb;
        let img: ImageBitmap;
        try {
          if (small && tier === 768 && asset.preview) {
            // Older versions generated an optional compressed 768px preview.
            // Reuse a valid one, never write a new derivative to the library.
            try {
              img = await createImageBitmap(asset.preview);
              const long = Math.max(img.width, img.height),
                expected = Math.min(768, Math.max(asset.w, asset.h)),
                aspectError = Math.abs(
                  img.width * asset.h - img.height * asset.w,
                );
              if (
                long > 768 ||
                long < expected * 0.75 ||
                aspectError > 2 * Math.max(asset.w, asset.h)
              ) {
                img.close();
                throw Error("Unexpected cached preview dimensions");
              }
            } catch {
              img = await createImageBitmap(
                file,
                decodeOptions(asset.w, asset.h, tier),
              );
            }
          } else {
            img = await createImageBitmap(
              file,
              decodeOptions(asset.w, asset.h, tier),
            );
          }
        } catch (error) {
          // An optional high-tier decoder failure must not poison the valid
          // fallback or make the entire photo disappear.
          if (small) {
            if (this.alive && this.desired.has(k)) this.blocked.add(k);
            return;
          }
          if (!dense) throw error;
          // The existing thumbnail is already capped at 256px.
          img = await createImageBitmap(file);
        }
        if (!this.alive || !this.desired.has(k)) img.close();
        else this.put(k, img);
      });
    }
    return fallback();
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
      // Visible thumbnails before quality; at most two center-near upgrades
      // during idle time, never one unbounded decode queue over active input.
      const thumbKey = this.thumbnailJobs.values().next().value;
      if (!thumbKey) {
        if (this.upgrading >= 2 || this.running > this.upgrading) break;
        const wait = this.idleAfter - performance.now();
        if (wait > 0) {
          if (!this.upgradeTimer)
            this.upgradeTimer = setTimeout(() => {
              this.upgradeTimer = undefined;
              if (this.alive) this.pump();
            }, Math.ceil(wait));
          break;
        }
      }
      let k = thumbKey;
      if (!k) {
        let nearest = Infinity;
        for (const [key, priority] of this.priority)
          if (this.queue.has(key) && priority < nearest) {
            k = key;
            nearest = priority;
          }
        k ||= this.queue.keys().next().value!;
      }
      const load = this.queue.get(k)!;
      this.thumbnailJobs.delete(k);
      this.priority.delete(k);
      this.queue.delete(k);
      const upgrade = !thumbnail(k);
      if (upgrade) this.upgrading++;
      this.running++;
      this.loading.add(k);
      load()
        .catch(() => {
          if (!this.alive || !this.desired.has(k)) return;
          if (upgrade) {
            this.blocked.add(k);
            return;
          }
          this.missing.add(k.split(":")[0]);
          this.warn(
            "Missing or unreadable image. Restore a backup to recover it.",
          );
        })
        .finally(() => {
          this.running--;
          if (upgrade) this.upgrading--;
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
    this.thumbnailJobs.clear();
    this.priority.clear();
    clearTimeout(this.upgradeTimer);
    this.upgradeTimer = undefined;
    this.blocked.clear();
    this.desired.clear();
    this.visible.clear();
    this.entries.forEach((i) => i.close());
    this.entries.clear();
    this.bytes = 0;
  }
}

export function bitmapBudget(gib = (globalThis.navigator as
  (Navigator & { deviceMemory?: number }) | undefined)?.deviceMemory) {
  const mib = !gib ? 128 : gib <= 2 ? 48 : gib <= 4 ? 96 : 128;
  return mib * 1024 * 1024;
}
