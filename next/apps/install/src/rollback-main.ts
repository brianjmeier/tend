import { resolve } from "node:path"

import { realWorld } from "../../../packages/world/src/real"
import { channelOf } from "../../channel/src/run"
import { rollback } from "./rollback"

const world = realWorld()
const channel = channelOf(world, { repo: resolve(import.meta.dir, "../../../.."), platform: process.platform, arch: process.arch, uid: process.getuid?.() ?? -1, bun: process.execPath, bunVersion: Bun.version })
if (typeof channel === "string") {
  process.stderr.write(`${channel}\n`)
  process.exit(2)
}

const code = await rollback(world, { ...channel, tools: { ...channel.tools, open: "/usr/bin/open" } }, process.argv.slice(2), (to, line) => {
  const stream = to === "out" ? process.stdout : process.stderr
  stream.write(`${line}\n`)
})
process.exit(code)
