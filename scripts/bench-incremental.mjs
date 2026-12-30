// Run from the repository root: node --expose-gc scripts/bench-incremental.mjs <base-ref>
// Exact source-only measurements; does not paint, write IndexedDB, or measure FPS.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
const baseRef = process.argv[2] ?? "edef5f0e295107b74c78065fb0f10c181a25bb6b";
const source =
  "import { Document } from './src/editor/Document'; import { shape, defaults } from './src/editor/model'; export {Document,shape,defaults}";
async function load(original) {
  const originals = original
    ? new Map(
        ["Document.ts", "geometry.ts"].map((p) => [
          p,
          execFileSync("git", ["show", baseRef + ":src/editor/" + p], {
            encoding: "utf8",
          }),
        ]),
      )
    : null;
  const bundle = await build({
    stdin: { contents: source, resolveDir: process.cwd(), loader: "ts" },
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    plugins: original
      ? [
          {
            name: "exact-baseline",
            setup(b) {
              b.onLoad(
                { filter: /\/src\/editor\/(Document|geometry)\.ts$/ },
                (a) => ({
                  contents: originals.get(a.path.split("/").at(-1)),
                  loader: "ts",
                }),
              );
            },
          },
        ]
      : [],
  });
  const m = { exports: {} };
  const { createRequire } = await import("node:module");
  new Function("module", "exports", "require", bundle.outputFiles[0].text)(
    m,
    m.exports,
    createRequire(import.meta.url),
  );
  return m.exports;
}
const percentile = (a, p) =>
  +a
    .slice()
    .sort((x, y) => x - y)
    [Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(3);
const [base, candidate] = await Promise.all([load(true), load(false)]);
for (const count of [100, 1000, 5000, 10000]) {
  const result = { base: [], candidate: [], baseAdd: [], candidateAdd: [] };
  for (const tag of ["base", "candidate", "candidate", "base"]) {
    const { Document, shape, defaults } = tag === "base" ? base : candidate;
    const d = new Document();
    d.setShapes(
      Array.from({ length: count }, (_, i) => ({
        ...shape(
          "rectangle",
          { x: (i % 100) * 35, y: Math.floor(i / 100) * 35, w: 25, h: 25 },
          defaults,
        ),
        id: "s" + i,
        z: i,
      })),
      [],
    );
    const target = d.shapes[Math.floor(count / 2)].id;
    const edit = (i) => {
      const s = d.byId.get(target);
      d.replace([{ ...s, x: s.x + (i % 2 ? 1 : -1) }]);
    };
    for (let i = 0; i < 12; i++) edit(i);
    global.gc?.();
    for (let i = 0; i < 60; i++) {
      const before = d.byId.get(target).x,
        t = performance.now();
      edit(i);
      result[tag].push(performance.now() - t);
      if (d.byId.get(target).x === before) throw Error("Edit failed");
    }
    for (let i = 0; i < 30; i++) {
      const s = {
        ...shape("rectangle", { x: 300, y: 300, w: 25, h: 25 }, defaults),
        id: "new" + i,
      };
      const t = performance.now();
      d.add([s], false);
      result[tag + "Add"].push(performance.now() - t);
      if (!d.byId.has(s.id)) throw Error("Append failed");
    }
  }
  console.log(
    JSON.stringify({
      count,
      ...Object.fromEntries(
        Object.entries(result).map(([k, a]) => [
          k,
          { p50: percentile(a, 0.5), p95: percentile(a, 0.95) },
        ]),
      ),
    }),
  );
}
