import { build } from "esbuild";
import { writeFile } from "node:fs/promises";
const result = await build({
  stdin: {
    contents:
      "import {createRoot} from 'react-dom/client';import App from './src/components/Workspace';createRoot(document.querySelector('#app')).render(<App/>)",
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  outfile: "bundle.js",
  minify: true,
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.url": "location.href",
  },
});
const source = (ext) =>
  result.outputFiles.find((f) => f.path.endsWith(ext)).text;
await writeFile(
  "Second-Brain.html",
  '<!DOCTYPE html><html lang="en"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Second Brain</title><style>body{margin:0}' +
    source(".css") +
    "</style><body><div id=app></div><script>" +
    source(".js").replace(/<\/script/gi, "<\\/script") +
    "</script></body></html>",
);
