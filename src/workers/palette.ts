import { extract } from "../features/imagePalette";
self.onmessage = ({ data }) =>
  self.postMessage(extract(data.pixels, data.count));
