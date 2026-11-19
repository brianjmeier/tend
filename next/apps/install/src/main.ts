import { resolve } from "node:path"

import { realWorld } from "../../../packages/world/src/real"
import { install, remove, type Asked } from "./index"

const USAGE = "usage: bun run install:next [remove]"

const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== "remove")) {
  process.stderr.write(`${USAGE}\n`)
  process.exit(2)
}

const world = realWorld()
const home = world.env.var("HOME")
if (home === null || !home.startsWith("/")) {
  process.stderr.write("HOME is not an absolute path, so there is no home folder to install Tend Gardens for.\n")
  process.exit(2)
}

const env = (["PATH", "HOME", "TMPDIR"] as const).flatMap((name) => {
  const value = world.env.var(name)
  return value === null ? [] : [[name, value] as const]
})

const asked: Asked = {
  repo: resolve(import.meta.dir, "../../../.."),
  applications: "/Applications",
  machine: { platform: process.platform, arch: process.arch, uid: process.getuid?.() ?? -1, home },
  tools: { launchctl: "/bin/launchctl", pgrep: "/usr/bin/pgrep", ditto: "/usr/bin/ditto" },
  env,
}

const done = await (args[0] === "remove" ? remove : install)(world, asked, (line) => process.stdout.write(`${line}\n`))
if (done.kind === "failed") {
  process.stderr.write(`${done.why}\n`)
  process.exit(1)
}
