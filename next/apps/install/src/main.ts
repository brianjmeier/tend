import { resolve } from "node:path"

import { realWorld } from "../../../packages/world/src/real"
import { startInstall, testMode, uninstallServer } from "../../channel/src/index"
import { channelOf } from "../../channel/src/run"
import { remove } from "./index"

const world = realWorld()
const args = process.argv.slice(2)
const channel = channelOf(world, { repo: resolve(import.meta.dir, "../../../.."), platform: process.platform, arch: process.arch, uid: process.getuid?.() ?? -1, bun: process.execPath, bunVersion: Bun.version })
if (typeof channel === "string") {
  process.stderr.write(`${channel}\n`)
  process.exit(2)
}

const say = (line: string): void => {
  process.stdout.write(`${line}\n`)
}

if (args.length === 1 && args[0] === "remove") {
  const done = await remove(world, channel, say)
  say(await uninstallServer({ world, launchctl: channel.tools.launchctl, uid: channel.machine.uid, home: channel.machine.home, env: channel.env }))
  if (done.kind === "failed") {
    process.stderr.write(`${done.why}\n`)
    process.exit(1)
  }
} else {
  const mode = testMode(args)
  if (mode !== "changed" && mode !== "full" && mode !== "untested") {
    process.stderr.write(`${mode}\n`)
    process.exit(2)
  }
  const started = await startInstall(world, channel, mode)
  if (started.kind === "refused") {
    process.stderr.write(`${started.why}\n`)
    process.exit(1)
  }
  say(`Installing ${started.version} in the background; follow ${started.log}`)
  process.exit(0)
}
