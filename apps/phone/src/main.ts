import { resolve } from "node:path"

import { realWorld } from "../../../packages/world/src/real"
import { buildForSimulator } from "./build"

const USAGE = "usage: bun run build:phone-sim"

const PLUTIL = "/usr/bin/plutil"

const repo = resolve(import.meta.dir, "../../..")
const world = realWorld()
const args = process.argv.slice(2)

const fail = (why: string, code: number): never => {
  process.stderr.write(`${why}\n`)
  process.exit(code)
}

if (args.length === 1 && args[0] === "build") {
  const built = await buildForSimulator(world, { repo, node: Bun.which("node"), plutil: PLUTIL })
  if (built.kind === "refused") fail(built.why, 1)
  else process.stdout.write(`${built.app}\n`)
} else {
  fail(USAGE, 2)
}
