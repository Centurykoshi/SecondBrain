import { processImage } from "../features/media";
self.onmessage = async ({ data }) => {
  try {
    self.postMessage(
      await processImage(data.file, data.quality, data.original),
    );
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
