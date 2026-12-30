import type { Asset } from "../editor/model";
import { processImage } from "./media";
export async function prepare(
  file: Blob,
  quality: boolean,
  original: boolean,
  signal: AbortSignal,
): Promise<Asset> {
  if (
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined" &&
    location.protocol !== "file:"
  ) {
    let worker: Worker | undefined;
    try {
      worker = new Worker(new URL("../workers/image.ts", import.meta.url));
      const w = worker;
      return await new Promise<Asset>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(Error("Canceled")), {
          once: true,
        });
        w.onmessage = (e) =>
          e.data.error ? reject(Error(e.data.error)) : resolve(e.data);
        w.onerror = () => reject(Error("Worker unavailable"));
        w.postMessage({ file, quality, original });
      });
    } catch (err) {
      if (
        signal.aborted ||
        (worker && (err as Error).message !== "Worker unavailable")
      )
        throw err;
    } finally {
      worker?.terminate();
    }
  }
  return processImage(file, quality, original);
}
