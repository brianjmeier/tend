import { resolve } from "node:path"

import { realWorld } from "../../../packages/world/src/real"
import { MANIFEST, pack } from "./index"

const USAGE = "usage: bun run build:next [--dirty]"

const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== "--dirty")) {
  process.stderr.write(`${USAGE}\n`)
  process.exit(2)
}

const repo = resolve(import.meta.dir, "../../../..")
const packed = await pack(realWorld(), { repo, out: `${repo}/.cache/next-build`, bun: process.execPath, dirty: args[0] === "--dirty" })

if (packed.kind === "refused") {
  process.stderr.write(`${packed.why}\n`)
  process.exit(2)
}

for (const file of [...packed.manifest.files, ...packed.manifest.archives]) process.stdout.write(`${String(file.bytes).padStart(10)}  ${file.path}\n`)
process.stdout.write(`built ${packed.manifest.build} in ${packed.at}, listed in ${MANIFEST}\n`)
for (const failed of packed.failed) process.stderr.write(`${failed.folder} was not built: ${failed.why}\n`)
process.exit(packed.failed.length === 0 ? 0 : 1)
