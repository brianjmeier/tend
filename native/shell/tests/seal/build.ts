import { readFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"

import type { BunPlugin } from "bun"

const RAW = /\?raw$/

const asText: BunPlugin = {
  name: "raw",
  setup: (build) => {
    build.onResolve({ filter: RAW }, (args) => ({ path: resolve(dirname(args.importer), args.path.replace(RAW, "")), namespace: "raw" }))
    build.onLoad({ filter: /.*/, namespace: "raw" }, async (args) => ({ contents: await readFile(args.path, "utf8"), loader: "text" }))
  },
}

const root = resolve(import.meta.dir, "../../../..")

const built = await Bun.build({
  entrypoints: [resolve(import.meta.dir, "framing.ts")],
  outdir: resolve(root, ".cache/seal"),
  naming: "framing.js",
  format: "iife",
  target: "browser",
  define: { "process.env.NODE_ENV": '"production"', "process.env": '{"NODE_ENV":"production"}', "import.meta.url": '"https://seal.invalid/"' },
  plugins: [asText],
})

if (!built.success) {
  console.error(built.logs.join("\n"))
  process.exitCode = 1
}
